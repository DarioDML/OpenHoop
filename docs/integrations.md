# Integrations, sharing and widgets

## Health Connect

On Android, OpenHoop can write heart rate (minute averages), resting heart rate, HRV (RMSSD), sleep sessions, exercise sessions, SpO2, respiratory rate and skin temperature to Health Connect, and read weight, body fat and steps from it. Each type has its own switch, and OpenHoop asks Health Connect only for the permissions of the types you turn on. The app declares these Health Connect permissions and no others: write heart rate, resting heart rate, heart rate variability, sleep, exercise, oxygen saturation, respiratory rate and skin temperature; read weight, body fat and steps.

- It writes only band data, never the simulated demo data, and only values the app also shows: a value the data cannot support is left out, not estimated. Sleep sessions have a start and an end but no stages.
- Each sync replaces only the records OpenHoop wrote itself in the last 30 days, with stable record ids, so a re-sync or a sleep correction updates instead of duplicating. Data from other apps is never changed or deleted.
- Weight and body fat from other apps go into the body log, labelled with the app they came from. They never overwrite or compete with your own entries: a day you entered by hand is skipped, an imported entry you edit becomes yours, and one you delete stays deleted.
- Steps from Health Connect only fill days without band steps. A day with any steps from the band keeps the band value, so the two are never added up. OpenHoop reads Health Connect's daily total, which Health Connect already de-duplicates across apps, keeps one total per day with the apps that wrote it, and shows it as level D "from Health Connect" on the steps screen, the steps tile and the steps card on the Load screen. Trends, lifetime totals, the daily brief and the coach still use band steps only. It never writes steps. The daily totals are stored in `health-connect.json` in the export, and turning the steps switch off removes them from OpenHoop (Health Connect keeps its own).
- Sync runs when you tap "Sync now", and after each band sync if you turn that on. To withdraw a permission or delete what OpenHoop wrote, use Health Connect itself.
- Android home-screen widgets cannot open the encrypted database. While at least one OpenHoop widget is on the home screen, the app keeps a small unencrypted file in its private cache with only the numbers the widget shows (Readiness, Sleep score, Load, resting heart rate, HRV, or the reason a value is missing), the day, the sync time and the app language. There is no name and no raw data in it. Android also keeps the drawn widget images in the app's private storage. Turning "Show values on widgets" off replaces the file with one that holds no values; removing the last widget deletes the file and the images. Neither is included in Android backups.

## Apple Health

On iPhone, OpenHoop does the same with Apple Health: it writes heart rate (minute averages), resting heart rate, sleep sessions, workouts, SpO2 and respiratory rate, and reads weight, body fat and steps. The rules above for Health Connect hold: band data only, the last 30 days, only its own records replaced, and a day with band steps keeps the band value. Two types stay off, and the app says why. Apple Health stores heart rate variability as SDNN, which is not the RMSSD OpenHoop measures. And it lets no other app store a wrist temperature.

iPhone never tells an app whether you allowed reading, so a refused read looks like an empty one. Apple Health also needs a permission that AltStore and SideStore cannot give with a free Apple ID. A copy without it says so and does everything else.

## Strava

OpenHoop can upload activities you choose to your own Strava account. It never reads anything from Strava: it asks only for `activity:write`.

- Strava offers no PKCE sign-in for apps without a server, and OpenHoop has no server. So you register a free Strava API application of your own at [strava.com/settings/api](https://www.strava.com/settings/api), set its **Authorization Callback Domain** to `localhost`, and paste its Client ID and Client Secret into You → Connections → Strava. They are kept only in the device's secure storage.
- Turn on "Network features" and "Strava" under You → Privacy and data first. Every request goes through the app's network gate, to `https://www.strava.com` only.
- Connecting opens Strava's mobile sign-in (`/oauth/mobile/authorize`) in a browser with the redirect `openhoop://localhost/strava-callback` and a random `state` that must come back unchanged; the code is exchanged at `/oauth/token`. Tokens are refreshed before they expire. If Strava refuses them (for example after you remove the app on strava.com), OpenHoop tries one refresh and then asks you to connect again. Disconnecting calls `/oauth/revoke` and wipes the app details and tokens from the phone.
- "Upload to Strava" is on the activity details screen. The sheet says exactly what will be sent. An activity with band heart rate or a GPS route is sent as a TCX file to `/api/v3/uploads`, and OpenHoop polls the upload until Strava has processed it. An activity with neither has no file to send, so OpenHoop creates a manual Strava entry with just the start, duration, sport type and name (`/api/v3/activities`).
- The first and last 200 m of a route are left out by default, as everywhere OpenHoop shows a route. A route shorter than 400 m is then not sent at all.
- OpenHoop remembers which activities it uploaded (the Strava upload and activity ids, in the app's settings), so the same activity is never uploaded twice. It notes an upload before sending it, so if Strava does not answer or the app is closed mid-upload, the activity shows "may already be on Strava" and is sent again only when you tap "Upload anyway". Strava's own duplicate check is reported as "already on Strava". Rate limits, a revoked sign-in, a rejected file and network errors are shown as such.

## Sharing an activity

From an activity you can make a snapshot image. The card is drawn on the phone, handed to the system share sheet and the temporary file is deleted afterwards. Nothing is uploaded. You choose which values appear, the name is off by default, and the time of day is never drawn. Each value keeps its level. A value the data cannot support is left out, and a card without heart rate says so.
## Routes

An activity started "with route" also records the phone's GPS position while it runs and the app is open. Fixes with an accuracy worse than 30 m, impossible jumps (faster than 12 m/s on foot or 30 m/s otherwise) and positions that did not move are skipped. Distance is the haversine sum over the recorded parts; a pause or a GPS gap of more than a minute starts a new part and adds no distance. Pace and speed use the activity's active time, and need at least 100 m. Elevation gain needs altitude on most fixes and ignores changes below 3 m.

## Health report

The health report is a PDF of the last 30 or 90 days that you can keep or share. It is made on the phone with `expo-print` from HTML that contains no network references, and is handed to the system share sheet. The temporary file is deleted after sharing and any leftover is removed at the next start. You choose the period, the sections and whether your name is on it. For each value it shows the average, the range, the trend, the coverage (days with data out of the days in the period) and the parity level of the value. Averages and ranges keep the level of the value they summarise. The trend compares the mean of the first half of the values with the mean of the second half and calls it rising or falling only when the difference is larger than the noise of the series (twice the standard deviation divided by the square root of the number of values), and needs at least 6 values. When there is no value, the report shows the reason, not a number. It ends with: not a medical device, OpenHoop's own estimates, generated on the date on this phone.

## iPhone widgets

The five home-screen widgets of Android exist on iPhone too, with a lock-screen widget beside them. They read a small unencrypted file with the same numbers as on Android, kept in a folder only OpenHoop and its widgets can open and left out of backups. The file holds the next three days of texts, so a widget ages by itself ("synced 5 hours ago", "from Monday") without the app running. Turning "Show values on widgets" off replaces the file, and removing the last widget deletes it. A lock-screen widget can be read without unlocking the phone.
