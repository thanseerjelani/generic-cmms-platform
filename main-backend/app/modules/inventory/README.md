# Inventory

Owns parts, part categories, stock records, inventory transactions, reservations, Work Order part planning/consumption and asset BOM relationships. Available stock should be derived from on-hand stock minus active reservations; avoid treating a manually maintained available quantity as authoritative. Keep the combined create-part/opening-stock UI separate from the logical Part and StockRecord persistence models.
