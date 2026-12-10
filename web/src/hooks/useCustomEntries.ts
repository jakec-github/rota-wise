import { useEffect, useState } from "react";
import { fetchCustomEntries } from "../api";

interface UseCustomEntriesOptions {
  // Behind a session, so a view that may be showing a logged-out visitor
  // says when it is worth asking. Defaults to true.
  enabled?: boolean;
}

// useCustomEntries reads the custom entries used recently, for the volunteer
// picker to suggest under Someone else. null while loading, and when the read
// failed: the suggestions are a convenience, so a failure leaves the picker
// taking any typed name, as it would with none, and is not reported.
export function useCustomEntries({
  enabled = true,
}: UseCustomEntriesOptions = {}): string[] | null {
  const [entries, setEntries] = useState<string[] | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    fetchCustomEntries()
      .then((loaded) => {
        if (live) setEntries(loaded);
      })
      .catch(() => {
        if (live) setEntries(null);
      });
    return () => {
      live = false;
    };
  }, [enabled]);

  return entries;
}
