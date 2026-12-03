# ochecast: user guide

ochecast runs your darts tournament at home. **One computer** runs ochecast. Your **TVs** show the live score and the standings, and a **phone** can film the dartboard for the TV in the lounge.

You don't need to install anything else, and you don't need an account or internet.

**What you need**

- A computer (Mac, Windows or Linux). This guide calls it **the ochecast computer**.
- One or more TVs with a web browser (most smart TVs have one).
- Optional: a phone that films the dartboard.
- Everything must be on **the same Wi-Fi**.

---

## 1. Download

1. Go to the **Releases** page: <https://github.com/therobhe/ochecast/releases>
2. Open the newest release. Under **Assets**, download the file for your computer:

   | Your computer | File to download |
   |---|---|
   | Mac with an Apple chip (M1, M2, M3, …) | `ochecast-…-macos-arm64.zip` |
   | Mac with an Intel processor | `ochecast-…-macos-x64.zip` |
   | Windows | `ochecast-…-win-x64.zip` |
   | Linux | `ochecast-…-linux-x64.zip` |

   *Which Mac do I have?* Click the Apple menu (top left) → **About This Mac**. If it says **Chip: Apple M…**, take `macos-arm64`. If it says **Processor: … Intel …**, take `macos-x64`.

3. **Unpack the file.**
   - **Mac:** double-click the zip file (Safari often does this by itself). You get a folder.
   - **Windows:** right-click the zip file → **Extract All…** → **Extract**. Always start ochecast from the extracted folder, not from inside the zip.
4. Move the folder to a place where it can stay, for example your **Documents** folder. ochecast saves your settings and the tournament in this folder.

## 2. Start it the first time: the security warning

ochecast is free and not registered with Apple or Microsoft, so your computer warns you the first time. This is expected.

**Mac**

1. Open the folder, **right-click** (or hold Control and click) the file **ochecast** → **Open** → in the message, click **Open**.
2. *No "Open" button?* (macOS 15 Sequoia and newer) Click **Done**. Open **System Settings** → **Privacy & Security**, scroll down to the message about "ochecast" and click **Open Anyway**. Confirm with your password, then click **Open**.

**Windows**

1. Double-click **ochecast.exe**.
2. A blue message says "Windows protected your PC". Click **More info** → **Run anyway**.

**Linux:** open a terminal in the folder and run `./ochecast`.

A window with white text on a dark background opens: **this is ochecast running.** Keep it open while you play. Closing it stops ochecast (your tournament is saved).

You only have to do this once. Next time, a double-click is enough.

## 3. Allow network access

Right after the start, your computer asks whether ochecast may use the network. **Allow it**, otherwise the TVs can't connect.

- **Mac:** "Do you want the application "ochecast" to accept incoming network connections?" → **Allow**.
- **Windows:** "Windows Defender Firewall has blocked some features…" → tick **Private networks** → **Allow access**.
- **Mac:** if you are asked whether the app may access a folder (for example "Documents" or "Downloads"), click **Allow**. ochecast saves its settings there.

## 4. The setup page opens by itself

Your web browser opens the **ochecast setup page**. It shows everything you need for the next two steps.

*Nothing opened?* Look at the ochecast window: next to **Setup:** is an address like `http://192.168.1.10:3000/`. Type it into your browser.

## 5. Set up the camera (optional)

1. Install a camera app on the phone (see [Camera apps](#camera-apps) below) and start its camera server.
2. The app shows an address on its screen, for example `http://192.168.1.23:8080`. The **IP address** is the part with the dots: `192.168.1.23`.
3. On the setup page, type the IP address into **Camera IP address**.
4. Click **Test**. After a moment you should see the camera picture.
5. Click **Save**. The lounge TV now shows the camera by itself.

Do you have a second phone that films the player? Click **+ Add a second camera** and do the same. The lounge then shows both pictures side by side.

*The app shows a different number after the colon, or a longer address?* Type the whole address as the app shows it, for example `192.168.1.23:4747/video`.

## 6. Open the pages on the TVs

The setup page shows an address and a QR code for every screen:

| Page | Where |
|---|---|
| **Control** | On the ochecast computer. This is where you enter the scores. Click **Open**. |
| **Livescore** | TV at the dartboard: big score of the current match. |
| **Lounge** | TV in the lounge: camera picture with the score and the standings. |
| **Table** | Any screen: standings and all matches. |
| **Results** | Any screen: the champion and the final table. Livescore and Lounge switch to it by themselves after the last match. |

On each TV:

1. Open the TV's web browser.
2. Type the address **exactly** as shown, including `http://` and the number after the colon (for example `http://192.168.1.10:3000/lounge`).
3. **Save it as a bookmark** (or start page). Next time, it's one click.
4. Switch the browser to full screen if your TV can do that.

The QR codes are handy for phones and tablets: scan one with the phone camera to open the page there, for example to watch the table from the sofa.

---

## Next time

1. Double-click **ochecast** (Mac/Linux) or **ochecast.exe** (Windows). The setup page opens again.
2. Open your bookmarks on the TVs.

The bookmarks keep working as long as the ochecast computer keeps its IP address. Tip: in your router's settings you can tell it to always give this computer the same address (often called "address reservation" or "fixed IP").

The phone's IP address can change too, for example after a restart. If the camera picture is missing, check the IP in the camera app and save it again on the setup page.

**Your tournament is saved after every throw.** If the computer crashes, just start ochecast again and continue where you stopped.

**New tournament:** close the ochecast window, delete the file `state.json` in the ochecast folder, start ochecast again.

## Camera apps

Any app that sends the camera picture as an **MJPEG / HTTP stream in your Wi-Fi** works. Recommendations:

- **Android:** **IP Webcam** by Pavel Khlebovich (free). Tap **Start server** at the bottom of its settings. Its address uses port 8080, which the setup page fills in for you: just type the IP.
- **iPhone / iPad:** **IP Camera Lite** or **DroidCam**. These use their own port and address: type the full address the app shows (see its help for the "browser" or "MJPEG" address).

**What to look for in a camera app**

- **MJPEG or HTTP stream in the local network.** No cloud service, no account. Quick check: type the app's address into the browser on your computer. If you see the picture there, it will work.
- **Adjustable resolution and frame rate.** 1280×720 at 15–25 frames per second is plenty. If the picture stutters, go lower.
- **Keep the display on** / don't let the phone sleep. Put the phone on a charger; streaming uses a lot of battery.
- **Password (optional).** Protects the camera from others on your Wi-Fi. Many TV browsers can't show a password-protected camera, though, so at home it's usually best to leave it off. If you use one, test the lounge TV.

## If something doesn't work

| Problem | What to do |
|---|---|
| A TV shows "No connection" | Is the ochecast window still open? Is the TV on the same Wi-Fi? Is the address exactly right? The page reconnects by itself. |
| The TVs can't open the address at all | Did you click **Allow** for network access (step 3)? On Windows: Start → "Windows Defender Firewall" → "Allow an app through firewall" → tick ochecast for **Private**. |
| No camera picture | Click **Test** on the setup page. Is the camera app running and showing its address? Same Wi-Fi? Did the phone's IP change? |
| The control page says only "this computer" may enter scores | Open Control on the ochecast computer itself (setup page → Control → Open). |
| The ochecast window says "Port … is already in use" | ochecast is already running in another window. Use that one, or close it first. |
| The setup page doesn't open | Type the address shown next to **Setup:** in the ochecast window into your browser. |

## For people with Node.js

If you have [Node.js](https://nodejs.org) (version 20 or newer) installed, you can also run ochecast from the source code: download it from GitHub (**Code** → **Download ZIP**), unpack it and double-click **start.command** (Mac) or **start.bat** (Windows). The first start needs internet once to install ochecast's parts. On a Mac, the first start may need right-click → **Open** as well.
