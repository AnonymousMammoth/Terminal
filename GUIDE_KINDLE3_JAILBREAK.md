# Kindle 3 Keyboard — Complete Jailbreak & Dashboard Setup Guide

This guide walks you safely from a stock **Kindle 3 (Kindle Keyboard)** to running the native **Kindle Wall Dashboard** via KUAL. Every step is reversible, and you can press **Home** anytime to return to normal Kindle mode.

---

## Step 1: Check Your Kindle 3 Model & Firmware

1. Turn on your Kindle 3 and press **Menu → Settings**.
2. Look at the bottom-right corner for the **Firmware Version** (e.g., `Kindle 3.4.2` or `Kindle 3.4.3`).
3. Look under **Device Info** for the **first 4 characters of your Serial Number**:

| Serial Prefix | Model | NiLuJe Package Code |
|---|---|---|
| **`B006`** | Kindle 3 3G + Wi-Fi (US/Canada) | `k3g` |
| **`B008`** | Kindle 3 Wi-Fi only | `k3w` |
| **`B00A`** | Kindle 3 3G + Wi-Fi (UK/Europe/International) | `k3gb` |

> **Firmware recommendation:** Update to **3.4.3** (or **3.4.2**) before jailbreaking if you are on an older 3.x firmware, as NiLuJe's `0.13.N` jailbreak targets firmware `3.3`–`3.4.3`. Official `.bin` updates can be downloaded from Amazon's Kindle Software Updates page and applied via USB (`Menu → Settings → Menu → Update Your Kindle`).
>
> **Important:** You do **not** need to register the Kindle with Amazon! (Amazon's modern TLS servers often reject Kindle 3 registration anyway—our dashboard talks only to your local NAS over plain LAN HTTP.)

---

## Step 2: Check 2.4 GHz Wi-Fi Compatibility

Before modding, verify your Kindle 3 can join your home Wi-Fi:

- **2.4 GHz only** (the Kindle 3 radio cannot see 5 GHz bands).
- **WPA2-PSK (AES)** security (does **not** support WPA3-only or mandatory Protected Management Frames / PMF).
- If your modern router uses WPA3 or band-steering and the Kindle refuses to connect, enable a dedicated **2.4 GHz IoT / Guest network** set to **WPA2-PSK** with PMF disabled, ensuring LAN access to your NAS IP is allowed.

Test under **Menu → Settings → Wi-Fi Networks** and confirm the Wi-Fi bars appear in the top-right status bar.

---

## Step 3: Download the Required Mod Packages (MobileRead)

From NiLuJe's official **"Snapshots of NiLuJe's hacks"** thread on the [MobileRead Kindle Developer's Corner](https://www.mobileread.com/forums/showthread.php?t=225030) (also linked from [kindlemodding.org](https://kindlemodding.org/)):

1. **Kindle 3 Jailbreak (`kindle-jailbreak-0.13.N.zip`)**
2. **MKK — MobileRead Kindlet Kit (`kindle-mkk-20141129-r*.tar.xz` or latest K3 MKK + updated dev certs)**
3. **KUAL — Kindle Unified Application Launcher (`KUAL-v2.7.*.tar.xz`)** — use the **legacy Kindlet (`KUAL-KDK-1.0.azw2`)** build for Kindle 3!
4. *(Optional but helpful for debugging)* **USBNetwork (`kindle-usbnetwork-0.57.N.zip`)** — lets you SSH into the Kindle if you ever want terminal access.

---

## Step 4: Install Jailbreak → MKK → KUAL

Connect your Kindle 3 to your Mac/PC via micro-USB so it mounts as a USB drive (referred to below as the Kindle's **root folder**, which is `/mnt/us` inside Linux).

### 4.1 Install the Jailbreak
1. Extract `kindle-jailbreak-0.13.N.zip`.
2. Pick the **one** `.bin` file matching your serial prefix from Step 1:
   - `B006` → `Update_jailbreak_0.13.N_k3g_install.bin`
   - `B008` → `Update_jailbreak_0.13.N_k3w_install.bin`
   - `B00A` → `Update_jailbreak_0.13.N_k3gb_install.bin`
3. Copy that `.bin` file into the **root folder** of the Kindle USB drive.
4. Safely eject the Kindle.
5. On the Kindle, go to **Home → Menu → Settings → Menu → Update Your Kindle** and select **OK**.
6. The Kindle will show `Update successful` (or display the jailbreak confirmation) and reboot.

### 4.2 Install MKK (MobileRead Kindlet Kit)
1. Reconnect the Kindle via USB.
2. From the MKK archive, copy the Kindle 3 installer `.bin` (`Update_mkk-*-k3*_install.bin`, e.g. `Update_mkk-20141129-k3w-B008_install.bin` matching your `k3g`/`k3w`/`k3gb` code) to the **root folder** of the Kindle.
3. Eject and run **Home → Menu → Settings → Menu → Update Your Kindle**.
4. *(If KUAL later shows an expired developer certificate error on Kindle 3, apply the updated `developer.keystore` / MKK cert patch from the same MobileRead thread.)*

### 4.3 Install KUAL
1. Reconnect the Kindle via USB.
2. From the KUAL archive, copy **`KUAL-KDK-1.0.azw2`** into the Kindle's **`documents/`** folder.
3. Create a folder named **`extensions`** in the Kindle's root folder (if it doesn't already exist).

---

## Step 5: Install the Kindle Wall Dashboard Extension

While the Kindle is connected via USB:

1. Copy the folder **`kindle/extensions/kindledash`** from this repository into the Kindle's **`extensions/`** folder so the layout looks like:
   ```text
   <Kindle USB Drive>/
   ├── documents/
   │   └── KUAL-KDK-1.0.azw2
   └── extensions/
       └── kindledash/
           ├── config.xml
           ├── menu.json
           ├── config.sh
           └── bin/
               ├── launch.sh
               ├── kindledash.sh
               ├── stop.sh
               ├── test_nas.sh
               └── keytest.sh
   ```
2. Open **`extensions/kindledash/config.sh`** in any text editor and update `NAS_URL` to your NAS IP address and port:
   ```sh
   NAS_URL="http://192.168.1.50:8080"
   ```
   - **Portrait (`600×800`)** and **Landscape (`800×600`)** orientation, rotation, screens, and auto-cycle are all controlled live from the NAS Web UI (`http://<your-nas-ip>:8080`) and pushed to the Kindle automatically on sync.
   - Use plain `http://` (never `https://` — the Kindle 3's 2010 SSL stack cannot negotiate modern TLS).
3. Safely eject the Kindle from your computer and plug it into your USB desk/wall power supply.

---

## Step 6: Test & Launch!

1. On your Kindle's Home screen, open the book titled **KUAL**.
2. Select **Kindle Wall Dashboard → Test NAS Connection**.
   - Look at the bottom two status lines of the KUAL screen: you should see:
     ```text
     NAS OK | Wi-Fi: CONNECTED
     Screens: overview calendar weather
     ```
   - If it says `NAS UNREACHABLE`, double-check your NAS IP/port in `config.sh`, verify the Docker container is reachable from your phone/laptop at `http://<nas-ip>:8080/health`, and verify the Kindle is connected to Wi-Fi.
3. Select **Kindle Wall Dashboard → Start Dashboard**.
   - KUAL closes, the Amazon UI cleanly stops (~3 seconds), and your first dashboard screen appears cleanly in Portrait (`600×800`) or Landscape (`800×600`)!
4. Try switching screens with the **Page Next / Prev** buttons, **D-pad**, or **`C`** (Calendar) / **`W`** (Weather) / **`O`** (Overview), press **`R`** to force a sync, and press **`Home`** to return cleanly to the normal Kindle UI.

---

## Troubleshooting

| Symptom | Cause & Fix |
|---|---|
| **KUAL says "This item is not signed by an authorized developer"** | MKK isn't installed or needs the updated MobileRead `developer.keystore` patch for FW 3.4.x. Re-apply Step 4.2. |
| **Screen stays on "Connecting to NAS..."** | Press **Home** to exit back to Kindle, check Wi-Fi is connected, and run **KUAL → Kindle Wall Dashboard → Test NAS Connection**. |
| **Image appears sideways or upside-down** | Pick your mounting angle under **Display → Kindle Mounting & Orientation** in the NAS Web UI (`http://<your-nas-ip>:8080`) and press **`R`** on the Kindle to sync immediately. |
| **Need to inspect Kindle logs** | Runtime logs are stored in RAM at `/tmp/kindledash.log` (not on the USB drive; reset on reboot) and can be viewed over SSH if you install USBNetwork. |
| **Kindle seems frozen / unresponsive** | Slide and hold the bottom power switch for **20 seconds** for a hard reboot—everything resets cleanly to normal Kindle mode, since Dashboard Mode makes zero permanent changes to Kindle system files. |
| **Stock screensaver appeared after touching the power slider** | Flicking the physical power slider triggers a hardware sleep event even when `preventScreenSaver` is enabled. Flick the slider again to wake it, or avoid touching the power switch while mounted. |
