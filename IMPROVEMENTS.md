# Later improvements

Not in the current stages. Add to this list instead of slipping the work into a stage that does not own it.

1. **Routing API.** Travel time is still straight-line distance × 15 km/h plus five minutes to get in the building (`src/lib/travel.ts`). Replace `estimateTravel` with a driving or transit matrix when there is a key and a budget. Keep the estimate as the fallback when the request fails.
2. **Push when a visit is confirmed or a payment is requested.** Today the other person sees it the next time they open the home.
3. **Encrypted photo backup.** Photos stay on the device because the household row has a 48KB cap. A private bucket with a per-home key would let a second phone see the lockbox photo.
4. **Offline map tiles.** The day map needs OpenStreetMap. A provider in a basement should still see the stop list, which they can, and a cached neighborhood.
5. **Several people on one provider login.** A company with two cleaners currently needs two accounts.
6. **Recurring visits that propose the next date** instead of only calendar events the customer types.
7. **A read-only household export for a provider** who is leaving, limited to the notes they were allowed to see.
