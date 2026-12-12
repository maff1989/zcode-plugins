PYTHON ?= python3
UV ?= uv
NODE ?= node

.PHONY: check test test-node verify

check:
	$(PYTHON) -m compileall -q linear-workflow/skills/linear-worklog/scripts scripts tests
	$(PYTHON) scripts/check_manifests.py

test:
	$(UV) run pytest

test-node:
	@if command -v $(NODE) >/dev/null 2>&1; then \
		cd zdrift && $(NODE) --test; \
	else \
		echo "node not found: skipping zdrift tests (install node to run them)"; \
	fi

verify: check test test-node
