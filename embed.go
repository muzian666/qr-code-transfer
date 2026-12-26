// Package heliograph embeds the web application served by the helio binary.
//
// The web directory is the whole product surface: a single page that does all
// encryption in the browser. The server around it has no API and no state.
package heliograph

import (
	"embed"
	"io/fs"
)

// webFiles holds the application, and nothing besides it.
//
// The patterns below are deliberately without "all:", so that every file and
// directory whose name begins with a dot or an underscore is left out. Tools
// that write their state next to the sources they look at (a .mimosa
// directory, a .DS_Store) must never end up inside a binary that is copied to
// a controlled machine. The one exception is vendor/noble, where three files
// begin with an underscore on purpose.
//
//go:embed web/assets web/index.html web/favicon.svg
//go:embed web/vendor/*.js web/vendor/*.mjs web/vendor/*.txt web/vendor/MANIFEST.json
//go:embed all:web/vendor/noble
var webFiles embed.FS

// Web returns the embedded web application rooted at its index.html.
func Web() (fs.FS, error) {
	return fs.Sub(webFiles, "web")
}
