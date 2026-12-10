package server

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"path"
	"regexp"
	"strings"
	"testing"
	"testing/fstest"

	qrt "github.com/muzian666/qr-code-transfer"
)

func testFS() fs.FS {
	return fstest.MapFS{
		"index.html":                     {Data: []byte("<!doctype html><title>t</title>")},
		"assets/js/app.js":               {Data: []byte("console.log('x')")},
		"assets/js/ui/view.mjs":          {Data: []byte("export const x = 1;")},
		"assets/css/app.css":             {Data: []byte("body{}")},
		"assets/css/fonts/example.woff2": {Data: []byte("font")},
		"vendor/LICENSE.example.txt":     {Data: []byte("license")},
		"vendor/MANIFEST.json":           {Data: []byte("{}")},
		"docs/notes.md":                  {Data: []byte("notes")},
	}
}

func newHandler(t *testing.T) http.Handler {
	t.Helper()
	handler, err := New(testFS())
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	return handler
}

func do(t *testing.T, handler http.Handler, method, target, body string) *httptest.ResponseRecorder {
	t.Helper()
	var reader *strings.Reader
	if body == "" {
		reader = strings.NewReader("")
	} else {
		reader = strings.NewReader(body)
	}
	request := httptest.NewRequest(method, target, reader)
	recorder := httptest.NewRecorder()
	handler.ServeHTTP(recorder, request)
	return recorder
}

var everyResponseHeaders = []struct{ name, value string }{
	{"Content-Security-Policy", ContentSecurityPolicy},
	{"Permissions-Policy", PermissionsPolicy},
	{"X-Content-Type-Options", "nosniff"},
	{"X-Frame-Options", "DENY"},
	{"Referrer-Policy", "no-referrer"},
	{"Cross-Origin-Opener-Policy", "same-origin"},
	{"Cross-Origin-Resource-Policy", "same-origin"},
	{"Cross-Origin-Embedder-Policy", "require-corp"},
	{"Cache-Control", "no-store, max-age=0"},
	{"Pragma", "no-cache"},
	{"Expires", "0"},
}

func assertHardened(t *testing.T, response *httptest.ResponseRecorder, where string) {
	t.Helper()
	for _, expected := range everyResponseHeaders {
		if got := response.Header().Get(expected.name); got != expected.value {
			t.Errorf("%s: %s = %q, want %q", where, expected.name, got, expected.value)
		}
	}
	if got := response.Header().Get("Set-Cookie"); got != "" {
		t.Errorf("%s: response sets a cookie: %q", where, got)
	}
	if got := response.Header().Get("Server"); got != "" {
		t.Errorf("%s: response advertises a server: %q", where, got)
	}
}

func TestServesTheDocument(t *testing.T) {
	handler := newHandler(t)
	response := do(t, handler, http.MethodGet, "/", "")
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", response.Code)
	}
	if got := response.Header().Get("Content-Type"); got != "text/html; charset=utf-8" {
		t.Errorf("Content-Type = %q", got)
	}
	if got := response.Header().Get("Clear-Site-Data"); got != ClearSiteData {
		t.Errorf("Clear-Site-Data = %q, want %q", got, ClearSiteData)
	}
	if strings.Contains(ClearSiteData, "cookies") {
		t.Error("Clear-Site-Data must not clear cookies: browsers share them across ports")
	}
	if body := response.Body.String(); !strings.Contains(body, "<!doctype html>") {
		t.Errorf("body = %q", body)
	}
	assertHardened(t, response, "GET /")
}

func TestServesAssetsWithTheirTypes(t *testing.T) {
	handler := newHandler(t)
	cases := map[string]string{
		"/assets/js/app.js":      "text/javascript; charset=utf-8",
		"/assets/js/ui/view.mjs": "text/javascript; charset=utf-8",
		"/assets/css/app.css":    "text/css; charset=utf-8",
	}
	for target, contentType := range cases {
		response := do(t, handler, http.MethodGet, target, "")
		if response.Code != http.StatusOK {
			t.Errorf("GET %s: status = %d, want 200", target, response.Code)
			continue
		}
		if got := response.Header().Get("Content-Type"); got != contentType {
			t.Errorf("GET %s: Content-Type = %q, want %q", target, got, contentType)
		}
		if got := response.Header().Get("Content-Length"); got == "" || got == "0" {
			t.Errorf("GET %s: Content-Length = %q", target, got)
		}
		if response.Header().Get("Clear-Site-Data") != "" {
			t.Errorf("GET %s: Clear-Site-Data belongs on the document only", target)
		}
		if response.Body.Len() == 0 {
			t.Errorf("GET %s: empty body", target)
		}
		assertHardened(t, response, "GET "+target)
	}

	// Names are case-sensitive, like any web server.
	if response := do(t, handler, http.MethodGet, "/ASSETS/JS/APP.JS", ""); response.Code != http.StatusNotFound {
		t.Errorf("GET /ASSETS/JS/APP.JS: status = %d, want 404", response.Code)
	}
}

func TestHeadSendsHeadersOnly(t *testing.T) {
	handler := newHandler(t)
	response := do(t, handler, http.MethodHead, "/assets/js/app.js", "")
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", response.Code)
	}
	if response.Body.Len() != 0 {
		t.Errorf("HEAD sent a body of %d bytes", response.Body.Len())
	}
	if got := response.Header().Get("Content-Length"); got == "" || got == "0" {
		t.Errorf("Content-Length = %q", got)
	}
	assertHardened(t, response, "HEAD /assets/js/app.js")
}

func TestOnlyGetAndHead(t *testing.T) {
	handler := newHandler(t)
	for _, method := range []string{http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions} {
		response := do(t, handler, method, "/", "data that must never be stored")
		if response.Code != http.StatusMethodNotAllowed {
			t.Errorf("%s: status = %d, want 405", method, response.Code)
		}
		if got := response.Header().Get("Allow"); got != "GET, HEAD" {
			t.Errorf("%s: Allow = %q", method, got)
		}
		assertHardened(t, response, method+" /")
	}
}

func TestRefusesWhatIsNotPartOfTheApplication(t *testing.T) {
	handler := newHandler(t)
	for _, target := range []string{
		"/missing.js",
		"/assets/",
		"/assets",
		"/vendor/MANIFEST.json",       // not a web file type
		"/vendor/LICENSE.example.txt", // not a web file type
		"/docs/notes.md",
		"/.git/config",
		"/../go.mod",
		"/%2e%2e/%2e%2e/etc/passwd",
		"/assets/js/../../../etc/passwd",
		"/assets/js/..%2f..%2f..%2fetc/passwd",
		"/assets/css/fonts/example.woff2",
	} {
		response := do(t, handler, http.MethodGet, target, "")
		if response.Code != http.StatusNotFound {
			t.Errorf("GET %s: status = %d, want 404", target, response.Code)
		}
		assertHardened(t, response, "GET "+target)
	}
}

func TestPolicyContainsNothingDangerous(t *testing.T) {
	for _, required := range []string{"default-src 'none'", "script-src 'self'", "connect-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'", "object-src 'none'"} {
		if !strings.Contains(ContentSecurityPolicy, required) {
			t.Errorf("Content-Security-Policy lacks %q", required)
		}
	}
	for _, forbidden := range []string{"unsafe-inline", "unsafe-eval", "wasm-unsafe-eval", "strict-dynamic", "http:", "https:", "*"} {
		if strings.Contains(ContentSecurityPolicy, forbidden) {
			t.Errorf("Content-Security-Policy contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{"microphone=(self)", "geolocation=(self)", "payment=(self)", "usb=(self)"} {
		if strings.Contains(PermissionsPolicy, forbidden) {
			t.Errorf("Permissions-Policy grants %q", forbidden)
		}
	}
	if !strings.Contains(PermissionsPolicy, "camera=(self)") {
		t.Error("Permissions-Policy must allow the camera")
	}
}

func TestRequiresAnIndex(t *testing.T) {
	if _, err := New(fstest.MapFS{"other.html": {Data: []byte("x")}}); err == nil {
		t.Error("New accepted a tree without index.html")
	}
	if _, err := New(nil); err == nil {
		t.Error("New accepted a nil filesystem")
	}
}

var (
	srcAttributeRe = regexp.MustCompile(`(?:src|href)\s*=\s*"([^"#]+)"`)
	importRe       = regexp.MustCompile(`(?m)^\s*(?:import|export)\s+(?:[^"';]*?\s+from\s+)?["']([^"']+)["']`)
)

func mustRead(t *testing.T, fsys fs.FS, name string) string {
	t.Helper()
	data, err := fs.ReadFile(fsys, name)
	if err != nil {
		t.Fatalf("reading embedded %s: %v", name, err)
	}
	return string(data)
}

// The binary is only useful if everything the page needs is inside it.
func TestEmbeddedApplicationIsComplete(t *testing.T) {
	web, err := qrt.Web()
	if err != nil {
		t.Fatalf("Web: %v", err)
	}
	handler, err := New(web)
	if err != nil {
		t.Fatalf("New: %v", err)
	}

	// Files that start with an underscore are easy to lose when embedding.
	for _, name := range []string{"vendor/noble/_blake.js", "vendor/noble/_md.js", "vendor/noble/_u64.js"} {
		if _, err := fs.Stat(web, name); err != nil {
			t.Errorf("%s is not embedded", name)
		}
	}

	// Everything index.html refers to.
	for _, reference := range srcAttributeRe.FindAllStringSubmatch(mustRead(t, web, "index.html"), -1) {
		target := reference[1]
		if !strings.HasPrefix(target, "./") {
			t.Errorf("index.html refers to %q: references must be relative", target)
			continue
		}
		response := do(t, handler, http.MethodGet, strings.TrimPrefix(target, "."), "")
		if response.Code != http.StatusOK {
			t.Errorf("index.html refers to %s, which is not served (status %d)", target, response.Code)
		}
	}

	// Every import in every module the page loads.
	count := 0
	err = fs.WalkDir(web, "assets/js", func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if entry.IsDir() {
			return nil
		}
		for _, module := range importRe.FindAllStringSubmatch(mustRead(t, web, name), -1) {
			specifier := module[1]
			count++
			if !strings.HasPrefix(specifier, ".") {
				t.Errorf("%s: bare import %q would need an import map", name, specifier)
				continue
			}
			target := path.Join(path.Dir(name), specifier)
			if _, err := fs.Stat(web, target); err != nil {
				t.Errorf("%s: imports %s, which is not embedded", name, target)
				continue
			}
			response := do(t, handler, http.MethodGet, "/"+target, "")
			if response.Code != http.StatusOK {
				t.Errorf("%s: imports %s, which the server does not serve", name, target)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walking embedded scripts: %v", err)
	}
	if count == 0 {
		t.Error("no imports found: the check is not looking at the right files")
	}

	// The vendored files must all be reachable, since the page loads them by URL.
	for _, name := range []string{"vendor/jsQR.js", "vendor/qrcode.mjs", "vendor/noble/argon2.js"} {
		response := do(t, handler, http.MethodGet, "/"+name, "")
		if response.Code != http.StatusOK {
			t.Errorf("%s is not served (status %d)", name, response.Code)
		}
	}
}
