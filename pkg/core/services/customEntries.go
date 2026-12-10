package services

import (
	"context"
	"fmt"
	"time"
)

// customEntryLookbackMonths is how far back a custom entry still counts as
// used recently: long enough to cover a rota or two, short enough that a group
// which stopped coming drops out of the suggestions (issue #353).
const customEntryLookbackMonths = 3

// CustomEntryStore reads the custom entries in use.
type CustomEntryStore interface {
	GetCustomEntriesSince(ctx context.Context, since time.Time) ([]string, error)
}

// RecentCustomEntries returns the custom entries used on Shifts in the last
// three months or later, plus those an Override pins, A–Z. They are what the
// volunteer picker offers under Someone else, so the same group is written the
// same way each time.
func RecentCustomEntries(ctx context.Context, store CustomEntryStore, now time.Time) ([]string, error) {
	entries, err := store.GetCustomEntriesSince(ctx, now.AddDate(0, -customEntryLookbackMonths, 0))
	if err != nil {
		return nil, fmt.Errorf("failed to read recent custom entries: %w", err)
	}
	return entries, nil
}
