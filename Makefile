.DEFAULT_GOAL := help

PNPM ?= pnpm
CARGO ?= cargo
PYTHON ?= python3

.PHONY: help install icons build-wasm build-wasm-release dev web build build-tauri bundle check test test-web test-rust fmt clean

help: ## Show available commands
	@awk 'BEGIN {FS = ":.*##"; printf "\n\033[1mSketyr — KeoH Game Suite\033[0m\n\n"} /^[a-zA-Z0-9_-]+:.*?##/ { printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2 } END { printf "\n" }' $(MAKEFILE_LIST)

install: ## Install JS/TS dependencies with pnpm (includes local wasm-pack)
	$(PNPM) install

icons: ## Generate PNG, ICO, and SVG app icons from scripts/generate-icons.py
	$(PYTHON) scripts/generate-icons.py

build-wasm: ## Build sketyr-wasm package (dev)
	$(PNPM) run build:wasm

build-wasm-release: ## Build sketyr-wasm package (release)
	$(PNPM) run build:wasm:release

dev: build-wasm ## Launch Sketyr desktop app (Tauri + Angular on :1480)
	$(PNPM) run tauri:dev

web: build-wasm ## Run only the Angular frontend in browser on http://localhost:1480
	$(PNPM) start

build: ## Build WASM (dev) and Angular production bundle
	$(PNPM) run build

build-tauri: ## Build WASM (release) and native Tauri desktop binary
	$(PNPM) run tauri:build

bundle: ## Build Linux packages (.deb, .rpm, .AppImage)
	$(PNPM) exec tauri build --bundles deb,rpm,appimage

check: ## Check the Rust workspace (cargo check --workspace)
	$(CARGO) check --workspace

test: test-rust test-web ## Run Rust workspace tests and Angular (Vitest) tests

test-web: build-wasm ## Run frontend unit tests (Vitest)
	$(PNPM) run test:ci

test-rust: ## Run Rust unit & integration tests across the workspace
	$(CARGO) test --workspace

fmt: ## Format Rust and TypeScript/HTML/SCSS files
	$(CARGO) fmt --all
	$(PNPM) exec prettier --write "src/**/*.{ts,html,scss}"

clean: ## Clean build artifacts
	rm -rf dist .angular coverage src/wasm-pkg
	$(CARGO) clean
