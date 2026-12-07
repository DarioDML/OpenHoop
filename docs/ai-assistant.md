# Use your own AI assistant

You can let an AI assistant that you already use, for example Claude Code, read your OpenHoop days and help you plan.

## Privacy first

OpenHoop itself sends nothing for this. It writes a file on your computer.

What you do with that file is different. When you paste it into an AI service, upload it, or let an assistant read it, your health data goes to that service. So does everything you write next to it, such as your goal, your injuries and your notes. That service's own terms apply: check what it keeps and whether it trains on it. If you do not want that, stop here.

The file holds one row per day: scores, sleep, heart rate and variability, breathing, blood oxygen, skin temperature and steps. It holds no name, no band identifiers, no GPS route, no workouts, no journal and no cycle entries.

## Get the file

You need a computer with the project on it: see [Building](building.md).

**From your phone.** In the app, open **You → Import, export and donate** and choose **Full database**. Move the zip to your computer and unzip it. The `openhoop.db` inside is not encrypted and holds far more than the day values, so keep it out of your assistant's folder.

**Then write the days.** Make a folder for your assistant, apart from the database, and run this in the OpenHoop folder:

```
npm run openhoop -- export --json --dir <assistant folder> --db <path to openhoop.db>
```

It writes one file, `openhoop_days.json`. Without `--json` the same command writes the whole database and CSV files, which is not what you want here.

To try it without a band:

```
npm run openhoop -- sim --days 9 --db ./openhoop-data/demo.db
npm run openhoop -- export --json --dir ./assistant-demo --db ./openhoop-data/demo.db
```

The file is as new as the database you give it. For newer days, make a new export on the phone first.

## What is in it

- `generated_at` and `app_version`
- `metrics`: for each value its name in the app, unit, [level](metrics/levels.md) and meaning
- `days`: oldest first. A value the data does not support is `null`, and `reasons` says why when OpenHoop knows. `flags` marks a day that is only partly recorded or had a wrong band clock

A day with no band data at all is not listed. The newest day may not be over yet.

A shortened example with invented values:

```json
{
  "days": [
    {
      "day": "2027-01-01",
      "readiness": null,
      "load": 40,
      "time_asleep": 420,
      "hrv": 50,
      "reasons": { "readiness": "needs-history" },
      "flags": []
    }
  ]
}
```

## The instruction file

Copy this into a file next to `openhoop_days.json`. Claude Code reads a file named `CLAUDE.md`; other assistants use their own name for it, or you can paste it at the start of a chat. Fill in the parts between `<` and `>`.

````markdown
# My training assistant

My data is in `openhoop_days.json` in this folder. It comes from OpenHoop.

## About me

- Event: <name of the event>
- Date: <date>
- Goal: <what I want from it>
- Normal week: <which sessions on which days>
- Injuries: <current and old>
- Never recommend: <things I will not or must not do>
- Coaching style: <for example short and direct>

## How you coach me

- Before any advice, run the export again and read the JSON:
  `npm --prefix <path to OpenHoop> run openhoop -- export --json --dir <full path to this folder> --db <full path to openhoop.db>`
  If you cannot run it, ask me for a new file.
- Look at the newest day. If it is older than yesterday, say so first.
- Every number comes with its date and its name from `metrics`.
- If a value is null, say "I don't have that". Never estimate one and present it as measured.
- Check that values make sense. A 41-hour workout is a data problem: ask me, do not advise on it.
- What I say about how I feel outranks the data. If the notes log mentions illness or injury in the last three days, ask me before you advise any hard session.
- When I correct you, add the correction to Corrections before you answer.
- When I tell you how I feel or what I did, add a dated line to the notes log.
- Give one recommendation in one sentence, then the reason with numbers, then stop.
- You are not a doctor. These numbers are estimates and not for medical decisions.

## Corrections

<empty at the start; the assistant adds dated lines>

## Notes log

<empty at the start; one dated line per entry>
````

## First prompts

Check what the data covers:

> Read openhoop_days.json. Which days does it cover, which days are missing, and for each value, on how many days is it null? Do not advise yet.

Morning check-in:

> Morning. I slept badly and my legs feel heavy. Re-run the export and tell me what to do today.
