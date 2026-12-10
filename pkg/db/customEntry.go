package db

import (
	"context"
	"fmt"
	"time"
)

// GetCustomEntriesSince returns the distinct custom entries the Organisation
// has used on Shifts starting on or after since — in published Allocations,
// Alterations and Pins — together with every custom entry an Override pins,
// ordered A–Z ignoring case.
//
// Override Pins carry no date: an Override is a standing rule, so a custom
// entry it names is in use now, however long ago the rule was written.
//
// A Shift's start is wall-clock time at the Organisation (ADR 0007), so since
// is compared by its date alone: a day either side of the cut-off is not worth
// a timezone.
func (d *DB) GetCustomEntriesSince(ctx context.Context, since time.Time) ([]string, error) {
	rows, err := d.pool.Query(ctx, `
		SELECT name FROM (
			SELECT a.custom_entry AS name
			FROM allocation a JOIN shift s ON s.id = a.shift_id
			WHERE s.organisation_id = $1 AND s.start_at >= $2::date
			UNION
			SELECT al.custom_value
			FROM alteration al JOIN shift s ON s.id = al.shift_id
			WHERE s.organisation_id = $1 AND s.start_at >= $2::date
			UNION
			SELECT p.custom_value
			FROM pin p JOIN shift s ON s.id = p.shift_id
			WHERE s.organisation_id = $1 AND s.start_at >= $2::date
			UNION
			SELECT op.custom_value
			FROM override_pin op JOIN override o ON o.id = op.override_id
			WHERE o.organisation_id = $1
		) entries
		WHERE name IS NOT NULL AND btrim(name) <> ''
		ORDER BY lower(name), name
	`, d.org(), since.Format("2006-01-02"))
	if err != nil {
		return nil, fmt.Errorf("failed to query recent custom entries: %w", err)
	}
	defer rows.Close()

	entries := []string{}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			return nil, fmt.Errorf("failed to scan custom entry: %w", err)
		}
		entries = append(entries, name)
	}
	return entries, rows.Err()
}
