// Package server serves the embedded web application.
//
// It is a static file server and nothing else. It has no API, accepts no
// request bodies, keeps no state and writes no logs, so there is no way to
// send data to it and nothing to save. Every response tells the browser to
// keep nothing: no caching, no framing, no third-party content, and a
// Content Security Policy that allows scripts only from this origin and no
// network requests at all.
package server

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strconv"
	"strings"
)

// ContentSecurityPolicy locks the page down to its own origin:
//
//   - scripts only from this origin, no inline script, no eval, no WASM;
//   - styles only from this origin;
//   - no outgoing requests of any kind (connect-src 'none'), so even a
//     compromised script could not exfiltrate anything through fetch, XHR,
//     WebSocket or EventSource.
const ContentSecurityPolicy = "default-src 'none'; " +
	"script-src 'self'; " +
	"style-src 'self'; " +
	"img-src 'self' data:; " +
	"media-src blob:; " +
	"connect-src 'none'; " +
	"font-src 'self'; " +
	"base-uri 'none'; " +
	"form-action 'none'; " +
	"frame-ancestors 'none'; " +
	"object-src 'none'; " +
	"worker-src 'none'; " +
	"manifest-src 'none'"

// PermissionsPolicy allows the camera for this origin only and turns every
// other powerful feature off.
const PermissionsPolicy = "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), " +
	"serial=(), bluetooth=(), hid=(), midi=(), encrypted-media=(), fullscreen=(self), " +
	"clipboard-write=(self), display-capture=(), browsing-topics=(), interest-cohort=()"

// ClearSiteData is sent with the document itself. It clears whatever an
// earlier page on this origin may have left in the browser before this one
// starts, so each load begins from nothing. It is scoped to this origin
// (scheme, host and port) and does not touch cookies, which browsers share
// across ports and which this application never sets.
const ClearSiteData = `"cache", "storage"`

var contentTypes = map[string]string{
	".html": "text/html; charset=utf-8",
	".js":   "text/javascript; charset=utf-8",
	".mjs":  "text/javascript; charset=utf-8",
	".css":  "text/css; charset=utf-8",
	".svg":  "image/svg+xml",
	".png":  "image/png",
	".ico":  "image/x-icon",
}

// New returns the handler serving the web application rooted at web.
func New(web fs.FS) (http.Handler, error) {
	if web == nil {
		return nil, errors.New("web: no files to serve")
	}
	if _, err := fs.Stat(web, "index.html"); err != nil {
		return nil, fmt.Errorf("web application is missing index.html: %w", err)
	}
	return &staticHandler{files: web}, nil
}

type staticHandler struct {
	files fs.FS
}

func (h *staticHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	header := w.Header()
	header.Set("Content-Security-Policy", ContentSecurityPolicy)
	header.Set("Permissions-Policy", PermissionsPolicy)
	header.Set("X-Content-Type-Options", "nosniff")
	header.Set("X-Frame-Options", "DENY")
	header.Set("Referrer-Policy", "no-referrer")
	header.Set("Cross-Origin-Opener-Policy", "same-origin")
	header.Set("Cross-Origin-Resource-Policy", "same-origin")
	header.Set("Cross-Origin-Embedder-Policy", "require-corp")
	header.Set("X-DNS-Prefetch-Control", "off")
	header.Set("X-Permitted-Cross-Domain-Policies", "none")
	header.Set("Cache-Control", "no-store, max-age=0")
	header.Set("Pragma", "no-cache")
	header.Set("Expires", "0")

	// GET and HEAD only. The request body, if any, is never read.
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		header.Set("Allow", "GET, HEAD")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	name, contentType, ok := h.resolve(r.URL.Path)
	if !ok {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	if name == "index.html" {
		header.Set("Clear-Site-Data", ClearSiteData)
	}

	file, err := h.files.Open(name)
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}

	header.Set("Content-Type", contentType)
	header.Set("Content-Length", strconv.FormatInt(info.Size(), 10))
	if r.Method == http.MethodHead {
		return
	}
	// A client that hangs up mid-transfer is routine, not an error worth acting on.
	_, _ = io.Copy(w, file)
}

// resolve maps a URL path to a file inside the embedded tree. Only names with
// an allowed extension are served, so license texts, the vendor manifest or
// any other non-web file can never be fetched.
func (h *staticHandler) resolve(urlPath string) (name string, contentType string, ok bool) {
	// Cleaning below a virtual root turns "..", encoded or not, into harmless dots.
	cleaned := path.Clean("/" + urlPath)
	name = strings.TrimPrefix(cleaned, "/")
	if name == "" || name == "." {
		name = "index.html"
	}
	contentType, ok = contentTypes[strings.ToLower(path.Ext(name))]
	if !ok {
		return "", "", false
	}
	return name, contentType, true
}
