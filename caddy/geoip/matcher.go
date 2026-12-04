// Package geoip adds a socket-peer matcher for the generated country allowlist.
package geoip

import (
	"fmt"
	"net/http"
	"net/netip"
	"os"

	"github.com/caddyserver/caddy/v2"
	"github.com/caddyserver/caddy/v2/caddyconfig/caddyfile"
	"github.com/caddyserver/caddy/v2/modules/caddyhttp"
	"stadt-land-klima.de/caddy/geoip/internal/ranges"
)

func init() {
	caddy.RegisterModule(MatchAllowedSource{})
}

type MatchAllowedSource struct {
	File string `json:"file"`
	list ranges.List
}

func (MatchAllowedSource) CaddyModule() caddy.ModuleInfo {
	return caddy.ModuleInfo{
		ID:  "http.matchers.slk_allowed_source",
		New: func() caddy.Module { return new(MatchAllowedSource) },
	}
}

func (matcher *MatchAllowedSource) UnmarshalCaddyfile(dispenser *caddyfile.Dispenser) error {
	dispenser.Next()
	if !dispenser.AllArgs(&matcher.File) || dispenser.NextBlock(0) {
		return dispenser.ArgErr()
	}
	return nil
}

func (matcher *MatchAllowedSource) Provision(_ caddy.Context) error {
	file, err := os.Open(matcher.File)
	if err != nil {
		return err
	}
	defer file.Close()

	matcher.list, err = ranges.Read(file)
	if err != nil {
		return fmt.Errorf("load GeoIP allowlist: %w", err)
	}
	return nil
}

func (matcher MatchAllowedSource) Match(request *http.Request) bool {
	peer, err := netip.ParseAddrPort(request.RemoteAddr)
	return err == nil && matcher.list.Contains(peer.Addr().Unmap().WithZone(""))
}

var (
	_ caddy.Provisioner        = (*MatchAllowedSource)(nil)
	_ caddyfile.Unmarshaler    = (*MatchAllowedSource)(nil)
	_ caddyhttp.RequestMatcher = (*MatchAllowedSource)(nil)
)
