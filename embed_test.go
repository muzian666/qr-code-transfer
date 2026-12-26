package heliograph

import (
	"bytes"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// embedded lists every file in the embedded application.
func embedded(t *testing.T) (fs.FS, map[string]bool) {
	t.Helper()
	web, err := Web()
	if err != nil {
		t.Fatalf("Web: %v", err)
	}
	files := map[string]bool{}
	err = fs.WalkDir(web, ".", func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() {
			files[path] = true
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walking the embedded files: %v", err)
	}
	return web, files
}

// The binary is what gets copied to a controlled machine, so it must hold the
// web directory as it is in a clean checkout: every source file, byte for
// byte, and no state that a tool wrote next to them.
func TestTheBinaryHoldsTheWebDirectoryAndNothingElse(t *testing.T) {
	web, inBinary := embedded(t)

	// Nothing whose name begins with a dot is in the binary, wherever it sits.
	for path := range inBinary {
		for _, part := range strings.Split(path, "/") {
			if strings.HasPrefix(part, ".") {
				t.Errorf("%s is local tool state and must not be in the binary", path)
			}
		}
	}

	// Every other file of the web directory is, unchanged.
	root := "web"
	wanted := 0
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, path)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		if rel == "." {
			return nil
		}
		// A dot directory is tool state all the way down.
		if strings.HasPrefix(entry.Name(), ".") {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.IsDir() {
			return nil
		}
		wanted += 1
		if !inBinary[rel] {
			t.Errorf("%s is part of the page but is not in the binary", rel)
			return nil
		}
		want, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		got, err := fs.ReadFile(web, rel)
		if err != nil {
			return err
		}
		if !bytes.Equal(want, got) {
			t.Errorf("%s in the binary differs from the source file", rel)
		}
		return nil
	})
	if err != nil {
		t.Fatalf("walking the web directory: %v", err)
	}
	if len(inBinary) != wanted {
		t.Errorf("the binary holds %d files, the web directory has %d", len(inBinary), wanted)
	}
	if wanted == 0 {
		t.Fatal("no source files were found next to the package")
	}
}
