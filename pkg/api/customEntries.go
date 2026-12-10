package api

import (
	"net/http"
	"time"

	"github.com/jakechorley/ilford-drop-in/pkg/core/services"
)

type listCustomEntriesResponse struct {
	CustomEntries []string `json:"customEntries"`
}

// handleListCustomEntries returns the custom entries used recently, A–Z, for
// the volunteer picker to suggest under Someone else.
func (h *Handler) handleListCustomEntries(w http.ResponseWriter, r *http.Request) {
	entries, err := services.RecentCustomEntries(r.Context(), h.store, time.Now())
	if err != nil {
		h.writeServiceError(w, err)
		return
	}
	if entries == nil {
		entries = []string{}
	}
	h.writeJSON(w, http.StatusOK, listCustomEntriesResponse{CustomEntries: entries})
}
