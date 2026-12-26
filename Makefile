VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
LDFLAGS := -s -w -X main.version=$(VERSION)
OUT    := dist

.PHONY: all build linux test run clean checksums

all: build linux

## build: a binary for this machine
build:
	mkdir -p $(OUT)
	go build -trimpath -ldflags "$(LDFLAGS)" -o $(OUT)/helio ./cmd/helio

## linux: static binaries for Ubuntu and other Linux machines
linux:
	mkdir -p $(OUT)
	GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags "$(LDFLAGS)" -o $(OUT)/helio-linux-amd64 ./cmd/helio
	GOOS=linux GOARCH=arm64 CGO_ENABLED=0 go build -trimpath -ldflags "$(LDFLAGS)" -o $(OUT)/helio-linux-arm64 ./cmd/helio

## test: protocol tests in Node and server tests in Go
test:
	npm test
	go test -count=1 ./...

## run: serve on 127.0.0.1:8765 for development
run:
	go run ./cmd/helio

## checksums: SHA-256 of everything in dist/, to verify a copy on another machine
checksums:
	cd $(OUT) && { sha256sum helio* 2>/dev/null || shasum -a 256 helio*; } > SHA256SUMS

clean:
	rm -rf $(OUT)
