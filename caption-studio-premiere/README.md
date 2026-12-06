# Caption Studio for Premiere Pro

**Turn Premiere Pro transcripts into styled captions with an editable layer for every word.**

Caption Studio is a JavaScript UXP plugin for Premiere Pro. It reads word timings from Premiere's built-in Speech to Text, groups them into short phrases, and adds native graphics above the edit. Each word can be corrected or restyled once in Premiere's Properties panel.

Built by [Kartikey Yadav](https://www.linkedin.com/in/kartikey-yadav-a84749215/).

## Features

- **Caption design.** Choose from styles such as Headline Stack, Serif Accent, and Chalk Notes. Reel Mix can use different designs for the opening headline, numbers, and dialogue.
- **Word timing.** Pick Smooth Slide-In, Word by Word, or Full Phrase. The animated modes use Adobe's word timestamps.
- **Hinglish.** Uses Premiere's Hindi language pack and converts Devanagari to Roman Hindi locally. Existing English spelling is preserved, and a glossary restores common English words transcribed in Devanagari.
- **Editable layout.** Choose fonts such as Poppins and Montserrat. Captions use the sequence's dimensions and are placed on a dedicated video track.

## Download and install on macOS

[Download Caption Studio](https://github.com/Kartikey77/caption-studio-premiere/archive/refs/heads/main.zip)

You’ll need **Premiere Pro 26.3 or later**, **Adobe Creative Cloud Desktop**, and **Python 3**. The download includes the plugin source and the installer builder. The builder uses the **Basic Title** and **Bold Presents** templates already on your Mac, so Adobe’s template files stay with your local copy.

1. Unzip the download. Open Terminal, type `cd ` with a space, drag the unzipped folder into Terminal, then press **Return**.
2. Run `python3 build.py`. It creates `dist/Caption-Studio-0.2.10.ccx`. If Premiere is installed somewhere else, run `python3 build.py --templates "/path/to/Essential Graphics"` with the template folder inside your Premiere app.
3. Double-click the `.ccx` to install it through Creative Cloud Desktop. Open or restart Premiere, then choose **Window → UXP Plugins → Caption Studio**. [Adobe’s UXP packaging guide](https://developer.adobe.com/premiere-pro/uxp/plugins/distribution/package/)

## Make your first captions

1. Open a sequence and select the audio track that contains dialogue.
2. Choose a style and **Smooth Slide-In** or **Word by Word**. For Hinglish, install Premiere’s Hindi Speech to Text language pack and choose **Hinglish** in the panel.
3. Click **Generate captions**. Select a new caption graphic and open **Properties** to correct or restyle an individual word.

## How it works

| File | Role |
| --- | --- |
| `premiere.js` | Reads the selected track and calls Premiere's transcript and timeline APIs. Maps dialogue through trims, playback speed, and nested sequences. |
| `core.js` | Normalizes transcripts, converts Hinglish text, groups words, and builds native graphics. |
| `typography.js` | Measures text and arranges words using the selected preset and font. |
| `main.js` | Connects the panel controls to the Premiere workflow. |

## Run the source checks

These checks use synthetic words and a simulated Premiere host. They cover transcript parsing, Hinglish conversion, timing, and nested audio.

```sh
node test.js --source-only
node test-premiere.js --source-only
```

The full graphics tests require the assets inside the locally built installer.
