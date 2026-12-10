package db_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/jakechorley/ilford-drop-in/pkg/db"
	"github.com/jakechorley/ilford-drop-in/pkg/db/dbtest"
)

// TestGetCustomEntriesSince checks the four places a custom entry is used —
// published Allocations, Alterations, Pins and Override Pins — and that the
// Shift-bound ones count only from the cut-off, while an Override's count
// whatever its age. Each name comes back once, A–Z ignoring case, and another
// Organisation's never.
func TestGetCustomEntriesSince(t *testing.T) {
	database, _ := dbtest.New(t)
	roleIDs := dbtest.SeedRoles(t, database)
	ctx := context.Background()
	lead := roleIDs["Team lead"]

	// An old rota, allocated, before the cut-off.
	old := &db.Rotation{ID: uuid.New().String()}
	oldShift := dbtest.Shift(old.ID, "2026-01-04")
	require.NoError(t, database.InsertDefinedRota(ctx, old, []db.Shift{oldShift}, nil, nil))
	require.NoError(t, database.InsertAllocationsAndSetAllocated(ctx, []db.Allocation{
		{ID: uuid.New().String(), ShiftID: oldShift.ID, RoleID: lead, CustomEntry: "Long gone club"},
	}, old.ID, time.Now()))

	// A recent rota, allocated, with an Alteration bringing someone in.
	recent := &db.Rotation{ID: uuid.New().String()}
	recentShift := dbtest.Shift(recent.ID, "2026-11-01")
	require.NoError(t, database.InsertDefinedRota(ctx, recent, []db.Shift{recentShift}, nil, nil))
	require.NoError(t, database.InsertAllocationsAndSetAllocated(ctx, []db.Allocation{
		{ID: uuid.New().String(), ShiftID: recentShift.ID, RoleID: lead, CustomEntry: "redbridge youth group"},
		{ID: uuid.New().String(), ShiftID: recentShift.ID, RoleID: lead, VolunteerID: "alice"},
	}, recent.ID, time.Now()))
	coverID := uuid.New().String()
	require.NoError(t, database.WithRotaLock(ctx, []string{recent.ID}, func(store db.RotaChangeStore) error {
		return store.InsertCoverAndAlterations(ctx,
			&db.Cover{ID: coverID, UserEmail: "jane@example.com"},
			[]db.Alteration{{ID: uuid.New().String(), ShiftID: recentShift.ID, Direction: "add", CustomValue: "St Mary's Church", CoverID: coverID, RoleID: lead}})
	}))

	// The rota in flight, with a Pin and the same entry pinned twice.
	inFlight := &db.Rotation{ID: uuid.New().String()}
	nextShift := dbtest.Shift(inFlight.ID, "2026-12-20")
	require.NoError(t, database.InsertDefinedRota(ctx, inFlight, []db.Shift{nextShift}, nil, nil))
	require.NoError(t, database.WithRotaPinLock(ctx, []string{inFlight.ID}, func(store db.PinTxStore) error {
		if err := store.InsertPin(ctx, db.Pin{ID: uuid.New().String(), ShiftID: nextShift.ID, RoleID: lead, CustomValue: "Ilford Rotary"}); err != nil {
			return err
		}
		return store.InsertPin(ctx, db.Pin{ID: uuid.New().String(), ShiftID: nextShift.ID, RoleID: lead, CustomValue: "Ilford Rotary"})
	}))

	// An Override's Pin, which has no date.
	require.NoError(t, database.InsertOverride(ctx, db.Override{
		ID: uuid.New().String(), RRule: "DTSTART;VALUE=DATE:20250105\nRRULE:FREQ=MONTHLY;BYDAY=1SU",
		Granularity: db.OverrideMatchesDate,
		Pins:        []db.OverridePin{{ID: uuid.New().String(), RoleID: lead, CustomValue: "Council outreach team"}},
	}))

	// Another Organisation's custom entry.
	other := database.ForOrganisation(dbtest.OtherOrganisation)
	otherRole := seedRole(t, other, "Elsewhere", 1)
	require.NoError(t, other.InsertOverride(ctx, db.Override{
		ID: uuid.New().String(), RRule: "DTSTART;VALUE=DATE:20261101\nRRULE:FREQ=WEEKLY;BYDAY=SU",
		Granularity: db.OverrideMatchesDate,
		Pins:        []db.OverridePin{{ID: uuid.New().String(), RoleID: otherRole, CustomValue: "Not ours"}},
	}))

	since, err := time.Parse("2006-01-02", "2026-09-10")
	require.NoError(t, err)
	entries, err := database.GetCustomEntriesSince(ctx, since)
	require.NoError(t, err)
	assert.Equal(t, []string{
		"Council outreach team",
		"Ilford Rotary",
		"redbridge youth group",
		"St Mary's Church",
	}, entries)
}

// None used is an empty list rather than nil.
func TestGetCustomEntriesSinceNone(t *testing.T) {
	database, _ := dbtest.New(t)
	entries, err := database.GetCustomEntriesSince(context.Background(), time.Now())
	require.NoError(t, err)
	assert.Equal(t, []string{}, entries)
}
