package main

import (
	"fmt"
	"net/netip"
	"strings"
	"testing"

	"stadt-land-klima.de/caddy/geoip/internal/ranges"
)

func TestCompileBuildsExclusiveIPv4AndIPv6Tiers(t *testing.T) {
	countries := strings.Fields(allowedCountries + " " + droppedCountries + " BR IN JP TW ZZ")
	var csv strings.Builder
	for index, country := range countries {
		fmt.Fprintf(&csv, "192.0.2.%d,192.0.2.%d,%s\n", index, index, country)
	}
	csv.WriteString("2001:db8::1,2001:db8::2,DE\n2001:db8::3,2001:db8::6,CN\n2001:db8::7,2001:db8::8,JP\n")
	result, err := compile(strings.NewReader(csv.String()))
	if err != nil {
		t.Fatal(err)
	}
	allowed, err := ranges.Read(strings.NewReader(result.caddy()))
	if err != nil {
		t.Fatal(err)
	}
	expected := map[string]string{
		"AU": "allow", "CA": "allow", "CH": "allow", "CY": "allow", "DE": "allow", "GB": "allow",
		"GP": "allow", "IS": "allow", "MD": "allow", "NO": "allow", "NZ": "allow", "TR": "allow",
		"UA": "allow", "US": "allow", "XK": "allow", "ZA": "allow",
		"BY": "drop", "CN": "drop", "HK": "drop", "KP": "drop", "MO": "drop", "RU": "drop", "SG": "drop",
		"BR": "deny", "IN": "deny", "JP": "deny", "TW": "deny", "ZZ": "deny",
	}
	for index, country := range countries {
		address := netip.MustParseAddr(fmt.Sprintf("192.0.2.%d", index))
		if tier, checked := expected[country]; checked {
			if allowed.Contains(address) != (tier == "allow") || result.dropped.Contains(address) != (tier == "drop") {
				t.Errorf("%s: expected %s", country, tier)
			}
			delete(expected, country)
		}
	}
	if len(expected) != 0 {
		t.Fatalf("missing countries from fixture: %v", expected)
	}
	for address, tier := range map[string]string{
		"2001:db8::1": "allow",
		"2001:db8::2": "allow",
		"2001:db8::6": "drop",
		"2001:db8::7": "deny",
		"2001:db8::9": "deny",
	} {
		ip := netip.MustParseAddr(address)
		if allowed.Contains(ip) != (tier == "allow") || result.dropped.Contains(ip) != (tier == "drop") {
			t.Errorf("%s: expected %s", address, tier)
		}
	}
	firewall := result.firewall()
	if !strings.Contains(firewall, "2001:db8::3-2001:db8::6") {
		t.Error("IPv6 range is missing from generated firewall")
	}
	const dropChain = `  chain drop_ingress {
    type filter hook prerouting priority raw; policy accept;
    ip saddr @drop_ipv4 counter drop
    ip6 saddr @drop_ipv6 counter drop
  }
}`
	if !strings.Contains(firewall, dropChain) {
		t.Error("the firewall must drop traffic by source IP before routing, regardless of port or protocol")
	}
}

func TestCompileRejectsInvalidOrIncompleteDatasets(t *testing.T) {
	for _, csv := range []string{
		"",
		"192.0.2.1,192.0.2.10,DE\n192.0.2.10,192.0.2.20,CN\n",
		"2001:db8::,192.0.2.1,DE\n",
		"192.0.2.1,192.0.2.1,de\n",
		"192.0.2.1,192.0.2.1,DE\n2001:db8::1,2001:db8::1,CN\n",
	} {
		if _, err := compile(strings.NewReader(csv)); err == nil {
			t.Errorf("accepted invalid or incomplete dataset %q", csv)
		}
	}
}
