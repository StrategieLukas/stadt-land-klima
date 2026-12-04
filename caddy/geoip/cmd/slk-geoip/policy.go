package main

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"

	"stadt-land-klima.de/caddy/geoip/internal/ranges"
)

// UN M49 Europe, EU outermost regions with distinct codes, Kosovo, and the
// explicitly allowed countries. Russia and Belarus are deliberately excluded.
const allowedCountries = "AD AL AT AU AX BA BE BG CA CH CY CZ DE DK EE ES FI FO FR GB GF GG GI GP GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MF MK MQ MT NL NO NZ PL PT RE RO RS SE SI SJ SK SM TR UA US VA XK YT ZA"

// The provider reports Hong Kong and Macao under separate ISO codes.
const droppedCountries = "BY CN HK KP MO RU SG"

type policy struct {
	allowed ranges.List
	dropped ranges.List
}

func compile(input io.Reader) (policy, error) {
	reader := csv.NewReader(input)
	reader.FieldsPerRecord = 3
	reader.ReuseRecord = true
	allowed := strings.Fields(allowedCountries)
	dropped := strings.Fields(droppedCountries)
	found := make(map[string]bool)
	var result policy
	var previous ranges.Interval
	for row := 1; ; row++ {
		record, err := reader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			return policy{}, fmt.Errorf("GeoIP CSV row %d: %w", row, err)
		}
		if row > 2_000_000 {
			return policy{}, errors.New("too many GeoIP intervals")
		}
		interval, err := ranges.Parse(record[0], record[1])
		if err != nil {
			return policy{}, fmt.Errorf("GeoIP CSV row %d: %w", row, err)
		}
		if previous.Last.IsValid() && previous.Last.Compare(interval.First) >= 0 {
			return policy{}, fmt.Errorf("GeoIP CSV row %d is out of order or overlaps an earlier interval", row)
		}
		previous = interval
		country := record[2]
		if len(country) != 2 || country[0] < 'A' || country[0] > 'Z' || country[1] < 'A' || country[1] > 'Z' {
			return policy{}, fmt.Errorf("GeoIP CSV row %d has an invalid country code", row)
		}
		switch {
		case slices.Contains(dropped, country):
			result.dropped = result.dropped.Append(interval)
			found[country] = true
		case slices.Contains(allowed, country):
			result.allowed = result.allowed.Append(interval)
			found[country] = true
		}
	}

	for _, country := range append(dropped, allowed...) {
		if !found[country] {
			return policy{}, fmt.Errorf("GeoIP database is missing country %s", country)
		}
	}
	for _, list := range []ranges.List{result.allowed, result.dropped} {
		if len(list) < 2 || !list[0].First.Is4() || !list[len(list)-1].Last.Is6() {
			return policy{}, errors.New("both tiers require IPv4 and IPv6 ranges")
		}
	}
	return result, nil
}

func (result policy) caddy() string {
	var content strings.Builder
	for _, interval := range result.allowed {
		fmt.Fprintf(&content, "%s %s\n", interval.First, interval.Last)
	}
	return content.String()
}

func (result policy) firewall() string {
	var content strings.Builder
	fmt.Fprintln(&content, "destroy table inet slk_geoip")
	fmt.Fprintln(&content, "table inet slk_geoip {")
	for _, family := range []struct {
		ipv4 bool
		name string
	}{{true, "ipv4"}, {false, "ipv6"}} {
		fmt.Fprintf(&content, "  set drop_%s {\n    type %s_addr\n    flags interval\n    elements = {\n", family.name, family.name)
		for _, interval := range result.dropped {
			if interval.First.Is4() != family.ipv4 {
				continue
			}
			fmt.Fprintf(&content, "      %s", interval.First)
			if interval.First != interval.Last {
				fmt.Fprintf(&content, "-%s", interval.Last)
			}
			fmt.Fprintln(&content, ",")
		}
		fmt.Fprintln(&content, "    }\n  }")
	}
	fmt.Fprintln(&content, `  chain drop_ingress {
    type filter hook prerouting priority raw; policy accept;
    ip saddr @drop_ipv4 counter drop
    ip6 saddr @drop_ipv6 counter drop
  }
}`)
	return content.String()
}
