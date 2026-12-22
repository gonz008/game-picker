# Game Picker

Can't decide what to play from a big retro library? Game Picker suggests a game from **your own** list, based on games you loved or a few quick questions.

It comes in two versions with the same picker inside:

- **Android app** for handhelds such as the Retroid Pocket. Controller-friendly.
- **Phone version** in the browser: **https://gonz008.github.io/game-picker/**

Game Picker starts empty. You give it your list of games with tags, and it only ever suggests games from that list.

## How it picks

- **"I have games I loved"**: pick three favourites. Game Picker shows what they have in common (for example *metroidvania*, *exploration*, *great music*). Mark each one as *more of this* or *less of this*, then get a pick.
- **"Start from scratch"**: answer a few questions. How long do you want to play (quick bursts or a long campaign)? How demanding should it be? Solo, co-op or head to head? What mood or genre?

Every pick comes with a reason, a few alternatives, a **Pick another** button and a system filter. Games without tags are never picked. The library screen lists them under **Needs tags**.

## Your game list

Import a **CSV**, **JSON** or **Markdown table**, or paste one in. Only the name is required.

```csv
name,system,tags,rating,favorite,romm_id
Super Metroid,SNES,"metroidvania:5; exploration:5; sci-fi:5; great music:4",★★★,yes,
Tetris,Game Boy,"puzzle:5; quick sessions:5; versus:4",,,
Contra,NES,"run-and-gun, co-op, challenging",,,
```

| Column | Required | Meaning |
|---|---|---|
| `name` | yes | The game's title |
| `system` | no | The console or platform |
| `tags` | no | Tags weighted 1–5. 5 means it's what the game is about, 1 means a light touch. Tags without a weight count as 3. Write them as `tag:5; tag:3` or `tag (5), tag (3)`. |
| `rating` | no | Stars (`★★☆`) or a number. Better-rated games get a small boost. |
| `favorite` | no | `yes` marks a ♥ favourite. A `♥` at the end of the name works too. |
| `romm_id` | no | The game's ID in your [RomM](https://github.com/rommapp/romm) server. The phone version can then open it in RomM's in-browser player. |

Any tag words work. The questions in "Start from scratch" use common ones (`quick sessions`, `long haul`, `beginner-friendly`, `challenging`, `co-op`, `versus` and so on) and hide any option your list has no games for. The example library has 81 tags you can borrow.

### The example library

[`examples/my-library.csv`](examples/my-library.csv) is one person's curated retro library: 1,076 games on 26 systems, each with 5–7 weighted tags. **Try an example library** on the first screen loads it, so you can see how the picker works before you build your own list.

Import adds to your library by default. Choose **Replace** to start over. **Export as CSV** saves your list, including favourites you've marked in the app.

## Install the Android app

Install with [Obtainium](https://github.com/ImranR98/Obtainium): **Add App** → `https://github.com/gonz008/game-picker`. Obtainium installs the latest release and keeps it updated. You can also download the APK from [Releases](https://github.com/gonz008/game-picker/releases).

Controls: the **D-pad** moves, **A** selects, **B** goes back.

On the results screen, **Find it in Cocoon** opens the [Cocoon](https://github.com/inssekt/CocoonFE) front-end, if it's installed, and tells you which system the game is under. Game Picker doesn't start games itself. Cocoon only tracks games it launched itself, so launching from Cocoon keeps its Home-button "back to game", playtime and close-and-launch working.

## Privacy

Your library stays on your device: browser storage for the phone version, app storage for the Android app. Nothing is uploaded. The only network request is downloading the example list when you ask for it.

## Roadmap

1. ✅ Picker, list import and export, example library, phone version, Android app
2. Library scan: find your games from ROM folders, Cocoon or RomM, and list the ones that need tags
3. Automatic tagging from RomM's metadata, and AI tagging with your own API key
4. For games that aren't on the device yet, a way to get them (for example from RomM through Argosy)

## Build it yourself

Every push to `main` builds the APK with GitHub Actions. A release is published only when the repo has a `KEYSTORE_BASE64` secret, a base64-encoded PKCS12 signing key, so updates always carry the same signature. In a fork, create your own key:

```sh
keytool -genkeypair -storetype PKCS12 -keystore gamepicker.p12 -alias gamepicker \
  -keyalg RSA -keysize 4096 -validity 36500 -storepass gamepicker -dname "CN=Game Picker"
base64 -w0 gamepicker.p12   # paste the output into the KEYSTORE_BASE64 secret
```

The page logic lives in `web/picker.js` and has no dependencies. Run its checks with `node tests/picker.test.js`. The Android app (`app/`) shows the same `web/` pages in a full-screen WebView.

## Licence

MIT. See [LICENSE](LICENSE).
