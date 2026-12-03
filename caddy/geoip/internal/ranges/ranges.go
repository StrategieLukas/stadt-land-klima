// Package ranges stores non-overlapping IP intervals in address order.
package ranges

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net/netip"
	"sort"
	"strings"
)

type Interval struct {
	First netip.Addr
	Last  netip.Addr
}

func Parse(first, last string) (Interval, error) {
	var interval Interval
	var err error
	if interval.First, err = netip.ParseAddr(first); err != nil {
		return Interval{}, err
	}
	if interval.Last, err = netip.ParseAddr(last); err != nil {
		return Interval{}, err
	}
	if interval.First.BitLen() != interval.Last.BitLen() ||
		interval.First.Is4In6() || interval.Last.Is4In6() ||
		interval.First.Zone() != "" || interval.Last.Zone() != "" ||
		interval.First.Compare(interval.Last) > 0 {
		return Interval{}, errors.New("invalid IP interval")
	}
	return interval, nil
}

type List []Interval

func (list List) Contains(address netip.Addr) bool {
	index := sort.Search(len(list), func(index int) bool {
		return list[index].Last.Compare(address) >= 0
	})
	return index < len(list) && list[index].First.Compare(address) <= 0
}

// Read accepts the bounded, sorted allowlist produced by slk-geoip.
func Read(reader io.Reader) (List, error) {
	var list List
	scanner := bufio.NewScanner(reader)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) != 2 || len(list) >= 1_000_000 {
			return nil, errors.New("invalid or oversized IP interval file")
		}
		interval, err := Parse(fields[0], fields[1])
		if err != nil {
			return nil, err
		}
		if len(list) > 0 && list[len(list)-1].Last.Compare(interval.First) >= 0 {
			return nil, errors.New("IP intervals must be sorted and disjoint")
		}
		list = append(list, interval)
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if len(list) < 2 || !list[0].First.Is4() || !list[len(list)-1].Last.Is6() {
		return nil, fmt.Errorf("IP interval file must contain IPv4 and IPv6 ranges")
	}
	return list, nil
}

// Append merges adjacent intervals. The caller supplies sorted, disjoint input.
func (list List) Append(interval Interval) List {
	if len(list) > 0 && list[len(list)-1].Last.Next() == interval.First {
		list[len(list)-1].Last = interval.Last
		return list
	}
	return append(list, interval)
}
