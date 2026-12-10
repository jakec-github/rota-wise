package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func decodeCustomEntries(t *testing.T, body []byte) []string {
	t.Helper()
	var resp struct {
		CustomEntries []string `json:"customEntries"`
	}
	require.NoError(t, json.Unmarshal(body, &resp))
	return resp.CustomEntries
}

// The picker's suggestions under Someone else: what the store says, as it says
// it, looking back three months from today.
func TestListCustomEntriesEndpoint(t *testing.T) {
	store := &mockStore{customEntries: []string{"Ilford Rotary", "Redbridge youth group"}}

	rec := doRequest(t, newTestHandler(store, testVolunteers()), http.MethodGet, "/api/custom-entries", "", rotaEditorCookie())
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.Equal(t, []string{"Ilford Rotary", "Redbridge youth group"}, decodeCustomEntries(t, rec.Body.Bytes()))

	want := time.Now().AddDate(0, -3, 0)
	assert.WithinDuration(t, want, store.customEntriesSince, time.Minute, "looks back three months")
}

// None used yet is an empty list, not null, so a client need not tell the two
// apart.
func TestListCustomEntriesEndpointEmpty(t *testing.T) {
	rec := doRequest(t, newTestHandler(&mockStore{}, testVolunteers()), http.MethodGet, "/api/custom-entries", "", rotaEditorCookie())
	require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
	assert.JSONEq(t, `{"customEntries":[]}`, rec.Body.String())
}

func TestListCustomEntriesEndpointStoreFailure(t *testing.T) {
	store := &mockStore{customEntriesErr: errors.New("connection refused")}
	rec := doRequest(t, newTestHandler(store, testVolunteers()), http.MethodGet, "/api/custom-entries", "", rotaEditorCookie())
	assert.Equal(t, http.StatusInternalServerError, rec.Code)
}
