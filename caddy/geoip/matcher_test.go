package geoip

import (
	"net/http/httptest"
	"strings"
	"testing"

	"stadt-land-klima.de/caddy/geoip/internal/ranges"
)

func TestMatchUsesSocketPeer(t *testing.T) {
	list, err := ranges.Read(strings.NewReader("192.0.2.10 192.0.2.20\n2001:db8::5 2001:db8::a\n"))
	if err != nil {
		t.Fatal(err)
	}
	matcher := MatchAllowedSource{list: list}
	for peer, allowed := range map[string]bool{
		"192.0.2.9:5000":           false,
		"192.0.2.10:5000":          true,
		"192.0.2.20:5000":          true,
		"192.0.2.21:5000":          false,
		"[::ffff:192.0.2.20]:5000": true,
		"[2001:db8::5]:5000":       true,
		"[2001:db8::a]:5000":       true,
		"[2001:db8::b]:5000":       false,
		"invalid":                  false,
	} {
		request := httptest.NewRequest("GET", "https://example.test/", nil)
		request.RemoteAddr = peer
		request.Header.Set("X-Forwarded-For", "192.0.2.10")
		request.Header.Set("Forwarded", "for=192.0.2.10")
		request.Header.Set("X-Real-IP", "192.0.2.10")
		if matcher.Match(request) != allowed {
			t.Errorf("peer %s: expected allowed = %t", peer, allowed)
		}
	}
}
