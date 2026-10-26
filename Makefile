.PHONY: help tree
help:
	@echo "Scaffold commands"
	@echo "  make tree  - print the repository tree (requires tree utility)"

tree:
	tree -a -I '.git|node_modules|.venv|__pycache__'
