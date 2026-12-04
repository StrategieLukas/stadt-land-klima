// slk-geoip prepares a gateway allowlist and firewall transaction from a single
// DB-IP country snapshot. The caller reviews and activates the generated files.
package main

import (
	"compress/gzip"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

const (
	dataset     = "https://download.db-ip.com/free/dbip-country-lite-%s.csv.gz"
	maxDownload = 16 << 20
	maxCSV      = 128 << 20
)

var errNotPublished = errors.New("GeoIP release is not published")

func main() {
	month := flag.String("month", "", "DB-IP release as YYYY-MM (defaults to the most recent monthly release)")
	flag.Usage = func() {
		fmt.Fprintln(flag.CommandLine.Output(), "Usage: slk-geoip [-month YYYY-MM] NEW_SNAPSHOT_DIRECTORY")
		flag.PrintDefaults()
	}
	flag.Parse()
	if flag.NArg() != 1 {
		flag.Usage()
		os.Exit(2)
	}
	if err := prepare(*month, flag.Arg(0)); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func prepare(month, destination string) error {
	if _, err := os.Lstat(destination); err == nil {
		return errors.New("snapshot destination already exists")
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	var result policy
	var err error
	if month == "" {
		now := time.Now().UTC()
		month = now.Format("2006-01")
		result, err = download(month)
		if errors.Is(err, errNotPublished) {
			month = time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -1, 0).Format("2006-01")
			result, err = download(month)
		}
	} else {
		if _, err := time.Parse("2006-01", month); err != nil {
			return errors.New("release month must be YYYY-MM")
		}
		result, err = download(month)
	}
	if err != nil {
		return err
	}

	temporary, err := os.MkdirTemp(filepath.Dir(destination), ".slk-geoip-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(temporary)
	for name, content := range map[string]string{
		"allowed-ranges": result.caddy(),
		"firewall.nft":   result.firewall(),
		"source": fmt.Sprintf("IP Geolocation by DB-IP (https://db-ip.com), CC BY 4.0\n"+
			"Release: %s\nSource: "+dataset+"\n", month, month),
	} {
		if err := os.WriteFile(filepath.Join(temporary, name), []byte(content), 0o600); err != nil {
			return err
		}
	}
	if err := os.Rename(temporary, destination); err != nil {
		return err
	}
	fmt.Printf("Prepared %s using DB-IP release %s\n", destination, month)
	return nil
}

func download(month string) (policy, error) {
	client := http.Client{
		Timeout:       90 * time.Second,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	response, err := client.Get(fmt.Sprintf(dataset, month))
	if err != nil {
		return policy{}, err
	}
	defer response.Body.Close()
	if response.StatusCode == http.StatusNotFound {
		return policy{}, fmt.Errorf("%s: %w", month, errNotPublished)
	}
	if response.StatusCode != http.StatusOK {
		return policy{}, fmt.Errorf("DB-IP download returned HTTP %d", response.StatusCode)
	}
	compressed := &io.LimitedReader{R: response.Body, N: maxDownload + 1}
	archive, err := gzip.NewReader(compressed)
	if err != nil {
		return policy{}, err
	}
	defer archive.Close()
	uncompressed := &io.LimitedReader{R: archive, N: maxCSV + 1}
	result, err := compile(uncompressed)
	if err == nil && (compressed.N <= 0 || uncompressed.N <= 0) {
		return policy{}, errors.New("GeoIP database exceeds the size limit")
	}
	return result, err
}
