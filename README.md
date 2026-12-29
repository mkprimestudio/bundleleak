# bundleleak

**Your build shipped your API key. One command tells you, before your users find out.**

`bundleleak` reads the real values out of your `.env` files, searches your build output for them, and fails with a file and line when one is there. Values are masked, so the report is safe to paste into a CI log.

```console
$ bundleleak
dist/assets/app.js:1  STRIPE_SECRET (sk_l…4e)  from .env
LEAK: 1 env value(s) and 0 env file(s) found in the build output.
$ echo $?
1
```

## Why this exists

Bundlers inline anything you reference, and `NEXT_PUBLIC_*`-style prefixes make it easy to reference the wrong variable. `gitleaks` and `TruffleHog` are excellent at finding *shapes* of secrets (AWS keys, PEM blocks, token patterns). They are not looking for the specific values that are sitting in your own `.env` right now, especially the internal ones: the partner API token, the webhook signing secret, the staging database URL.

`bundleleak` asks a different question: **is any value from my env files present in the files I am about to publish?** That question has an exact answer, and it does not need a rule set or a service.

## Install

No dependencies, Node 18 or newer.

```bash
npx bundleleak            # once, without installing
npm i -g bundleleak       # or globally
```

Or clone it and run `node bin/bundleleak.js`.

## Use

```bash
bundleleak                          # scan dist, build, out, public, www, static, .next/static
bundleleak --dir dist,storybook-static
bundleleak --env .env.production --env .env.local
bundleleak --min-length 12          # ignore values shorter than this
bundleleak --json                   # machine readable, for scripts
```

Exit codes: `0` clean, `1` a value or an env file was found in the output, `2` bad arguments. That makes it a one-line CI gate:

```yaml
- run: npm run build
- run: npx bundleleak --dir dist
```

## What it does, exactly

1. Reads `.env`, `.env.local`, `.env.development(.local)`, `.env.production(.local)` (or the ones you pass).
2. Drops values that are too short to be meaningful (default: under 8 characters) and obvious placeholders (`changeme`, `your-key-here`, `<token>`, `xxxx`, `true`, values made of one or two distinct characters).
3. Walks the build output, skipping `node_modules`, `.git`, files over 8 MB and binary files.
4. Reports every hit as `file:line  VARIABLE (masked)  from .env-file`.
5. Also flags an env file that ended up inside the output folder itself.

The raw value never appears in the output. The mask keeps the first four and last two characters so you can tell which key leaked without printing it.

## Limitations, honestly

- It finds values it can compare exactly. A secret that the bundler transformed (base64, split across chunks, minified into a string table) will not match. This is a check for the common case, not a proof of safety.
- Only `KEY=value` env files are read: no `.env.vault`, no 1Password or Doppler injection. Point `--env` at whatever file holds the real values.
- Placeholder detection is a heuristic. If your real token is literally `changeme`, this tool will not protect you from much.
- It scans text. Compressed or binary assets are skipped, so a secret inside a `.zip` in `public/` is out of scope.

## Tests

```bash
npm test
```

Ten tests on Node's own runner, covering env parsing (quotes, `export`, comments, empty values), placeholder filtering, masking, a real leak found with the right file and line, short and placeholder values ignored, binary files skipped, an env file inside the output, clean exit 0 and leaky exit 1, a missing build folder, and bad arguments.

## License

MIT, see [`LICENSE`](LICENSE). Built by [Mohamed Kamal](https://github.com/mkprimestudio).

---

<div dir="rtl">

## بالعربي

**الملف اللي هتنشره فيه مفتاحك؟ أمر واحد يقولك قبل ما حد يشوفه.**

`bundleleak` بيقرا القيم الحقيقية من ملفات `.env` عندك، ويدوّر عليها جوه مجلد البناء (dist / build / out …). لو لقى قيمة، بيقولك الملف والسطر ويخرج بكود 1، فتقدر تحطه في الـCI كبوابة.

```bash
npx bundleleak
npx bundleleak --dir dist,storybook-static --min-length 12
npx bundleleak --json
```

- بيقرا `.env` و`.env.local` و`.env.production` وأخواتهم، أو اللي تحدده بـ`--env`.
- بيستبعد القيم القصيرة والحاجات الواضحة زي `changeme` و`your-key-here` و`<token>`.
- بيقولك `file:line  VARIABLE (sk_l…4e)` — القيمة متقنّعة، فالتقرير آمن تحطه في لوج الـCI.
- بيبلّغ كمان لو ملف `.env` نفسه اتحط جوه مجلد البناء.

مفيش أي dependencies، ومحتاج Node 18 أو أحدث. الترخيص MIT.

**حدوده بصراحة:** بيدوّر على القيمة زي ما هي، فلو الـbundler غيّر شكلها (base64 أو تقسيم) مش هيلاقيها. وده فحص للحالة الشائعة، مش ضمان إن الملف نضيف 100%.

</div>
