PYTHON ?= python3
UV ?= uv

.PHONY: check test verify

check:
	$(PYTHON) -m compileall -q linear-workflow/skills/linear-worklog/scripts scripts tests
	$(PYTHON) scripts/check_manifests.py

test:
	$(UV) run pytest

verify: check test
