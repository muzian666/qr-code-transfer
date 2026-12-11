// Command qrt serves the QR Transfer (隔网传码) web application on the local
// machine. It is the only piece that has to be installed on an offline
// computer: one static binary with the whole application embedded.
//
//	qrt                  listen on 127.0.0.1:8765
//	qrt -addr 127.0.0.1:9000
//	qrt -open            also open the page in the default browser
package main

import (
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"runtime"
	"time"

	"github.com/muzian666/qr-code-transfer"
	"github.com/muzian666/qr-code-transfer/internal/server"
)

// version is set at build time with -ldflags "-X main.version=...".
var version = "dev"

const defaultAddr = "127.0.0.1:8765"

func main() {
	addr := flag.String("addr", defaultAddr, "listen address; keep it on the loopback interface so only this machine can reach the page")
	open := flag.Bool("open", false, "open the page in the default browser")
	showVersion := flag.Bool("version", false, "print the version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Println(version)
		return
	}
	if err := run(*addr, *open); err != nil {
		fmt.Fprintf(os.Stderr, "qrt: %v\n", err)
		os.Exit(1)
	}
}

func run(addr string, open bool) error {
	web, err := qrt.Web()
	if err != nil {
		return fmt.Errorf("embedded web application is missing: %w", err)
	}
	handler, err := server.New(web)
	if err != nil {
		return err
	}

	// Fail now, with a clear message, if the port is taken.
	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return fmt.Errorf("cannot listen on %s: %w", addr, err)
	}
	defer listener.Close()

	pageURL := &url.URL{Scheme: "http", Host: listener.Addr().String(), Path: "/"}
	if !isLoopback(listener.Addr()) {
		fmt.Fprintf(os.Stderr, "warning: listening on %s — other devices on the LAN can also open this page.\n", listener.Addr())
	}
	fmt.Fprintf(os.Stderr, "QR Transfer (隔网传码) %s is running: %s\nPress Ctrl+C to stop.\n", version, pageURL)

	srv := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       20 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
		// No request logging: there is nothing to log and no reason to write to disk.
		ErrorLog: log.New(io.Discard, "", 0),
	}

	if open {
		go openBrowser(pageURL.String())
	}

	err = srv.Serve(listener)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}

func isLoopback(addr net.Addr) bool {
	host, _, err := net.SplitHostPort(addr.String())
	if err != nil {
		return false
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func openBrowser(target string) {
	var command *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		command = exec.Command("open", target)
	case "windows":
		command = exec.Command("rundll32", "url.dll,FileProtocolHandler", target)
	default:
		command = exec.Command("xdg-open", target)
	}
	// Opening a browser is a convenience; failure is harmless.
	if command.Start() == nil {
		_ = command.Wait()
	}
}
