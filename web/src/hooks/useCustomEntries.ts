import { useCallback, useEffect, useState } from "react";
import { fetchCustomEntries } from "../api";

interface UseCustomEntriesOptions {
  // Behind a session, so a view that may be showing a logged-out visitor
  // says when it is worth asking. Defaults to true.
  enabled?: boolean;
}

interface CustomEntries {
  // null while loading, and when the first read failed: the suggestions are a
  // convenience, so a failure leaves the picker taking any typed name, as it
  // would with none, and is not reported.
  customEntries: string[] | null;
  // Reads them again. A screen calls it after each save, since a save may
  // have used a name the list does not have yet (issue #353).
  reload: () => void;
}

// useCustomEntries reads the custom entries used recently, for the volunteer
// picker to suggest under Someone else.
export function useCustomEntries({
  enabled = true,
}: UseCustomEntriesOptions = {}): CustomEntries {
  const [entries, setEntries] = useState<string[] | null>(null);
  const [reloads, setReloads] = useState(0);

  // A reload keeps the list it has until the new one arrives, so an open
  // picker does not empty and refill, and keeps it when the read fails.
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchCustomEntries()
      .then((loaded) => {
        if (live) setEntries(loaded);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [enabled, reloads]);

  const reload = useCallback(() => setReloads((n) => n + 1), []);
  return { customEntries: entries, reload };
}
