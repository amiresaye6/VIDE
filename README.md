# VIDE
Visual Indexing &amp; Data Extraction

start updating.
**System Requirements & Architecture Specification**

## 1. Executive Summary & Core Vision

**VIDE** (*Visual Indexing & Data Extraction*) v1 is a **100% offline local-network (LAN) web application** built as a practical helper tool alongside existing company workflows. Instead of replacing legacy systems all at once, VIDE v1 acts as a fast preparation and extraction bridge: operators view film chapters from the Windows filesystem, enter or region-OCR dynamic contract fields, and **export structured Excel (`.xlsx`) files** that feed directly into the existing data-entry workflow.

By keeping everything **self-contained ("in-the-box")** on the local network—with zero internet calls, zero external CDNs, and lightweight Express + React + JavaScript + SQLite tooling—VIDE v1 stays fast, predictable, and easy to maintain.

---

## 2. Legacy Filesystem & Domain Rules (Strict Compatibility)

Because upstream scanning stations and existing company workflows depend on the current Windows directory layout, VIDE v1 **reads this structure non-destructively** (read-only access to source image folders):

1. **Projects Level:** Top-level directories represent distinct projects/contracts, each identified by a unique project folder name (e.g., `\ArchiveRoot\<Project_Name>\`).
2. **Films Level:** Inside each project folder sit sequentially indexed **Film** subfolders (`1`, `2`, `3`, ..., `N`).
3. **Pages & Chapter Divider Convention:**
* Scanners save scanned pages sequentially inside a Film folder as `.jpg` or `.jpeg` files (e.g., `0001.jpg`, `0002.jpg`, `0003.jpg`...).
* When a chapter/batch ends, the scanning operator duplicates the **last image of that chapter** and appends `X` to the extension (e.g., `0003.jpg` + `0003.jpgx` or `0003.jpeg` + `0003.jpegx`).
* **Chapter Parsing Algorithm:** When loading a Film folder, the backend sorts filenames naturally/alphanumerically:
* Standard images (`*.jpg`, `*.jpeg`) accumulate into the active **Chapter**.
* Reaching a divider file (`*.jpgx`, `*.jpegx`) closes the current Chapter at the matching base image (`0003.jpg`), and the next image (`0004.jpg`) begins the next Chapter.
* Divider files (`*x`) mark boundaries only; they do not appear as duplicate pages in the viewer.





---

## 3. Architectural Decision: LAN Web App & "In-the-Box" Offline Runtime

**Decision:** Run VIDE v1 as a **self-hosted LAN website** on a central machine inside the company network, opened by operator PCs via browser (`http://<server-ip>:<port>`).

* **Web App (Not Desktop):** One deployment and update on the server serves every workstation immediately over the local network, while reading shared Windows storage and writing SQLite records centrally.
* **Strictly Offline / "In-the-Box":**
* All frontend packages, UI components, icons, and fonts bundle locally into the build—no external CDN links or online requests.
* OCR model weights and runtime dependencies are pre-installed/cached locally on the host machine so the entire stack runs offline out of the box.



---

## 4. Functional Requirements (v1 Scope)

### 4.1 Project, Film & Chapter Navigation

* **Project Selector:** Lists projects found under the configured Windows root directory.
* **Film List:** Displays numbered films (`1..N`) for the chosen project along with basic progress status (*Not Started*, *In Progress*, *Exported*).
* **Chapter List:** Uses `*x` divider markers to group pages into chapters inside the active film and shows page ranges/counts per chapter.

### 4.2 Image Viewer Controls

* **Page Controls:** Next page, previous page, jump to **first image** in the current chapter, and jump to **last image** in the current chapter.
* **Chapter Controls:** Move to **next chapter** and **previous chapter**.
* **Zoom & Pan:** Zoom in/out via mouse wheel and viewer controls, drag to pan across high-resolution scans, and reset/fit view as needed.

### 4.3 Dynamic Contract Fields & Manual Entry

* **Per-Contract Dynamic Keys:** Each project/contract defines its own ordered set of keys (for example: `Project ID`, `Project Name`, `Engineer Name`, `Project Date`).
* **Manual Fallback First:** Operators can type or edit any field directly at any time—crucial for handwritten text, unclear scans, or fields where manual typing is faster.
* **Keyboard Confirmation:** Pressing `Enter` (or clicking confirm) accepts the current field value and moves focus cleanly to the next field.

### 4.4 Color-Coded Region-Select OCR ("Rubber-Band Selection")

* **Selective Region Capture:** Full-page OCR is skipped to avoid long wait times and cluttered output. Drawing a rectangle around a specific printed region crops only that area and sends it to the local OCR service.
* **Fixed Color Index per Selection Order:** Each field/selection slot keeps a fixed visual color on the image canvas so operators can immediately tell which selection matches which field:
* **1st Selection / Field 1:** Red
* **2nd Selection / Field 2:** Green
* **3rd Selection / Field 3:** Purple
* **4th Selection / Field 4:** Yellow
* **5th+ Selection:** Distinct fixed colors (e.g., Blue, Orange, Cyan) in sequence.


* **Bilingual Local OCR:** Extracts printed **Arabic** and **English** text into the active input field for quick operator review and `Enter` confirmation before moving on.

### 4.5 Excel Export (v1 Output)

* **No Search Module in v1:** Dedicated search and historical lookup views are deferred past v1.
* **Direct Excel Generation:** VIDE v1 saves collected entries in SQLite during work and **exports data to an Excel (`.xlsx`) file** structured around the contract's keys and source film/chapter/page reference—ready for operators to use directly with the existing data-entry workflow.

---

## 5. Technical Stack (100% Offline, Minimal Dependencies)

* **Backend:** **Node.js + Express (JavaScript)** — handles Windows folder/file scanning, `.jpgx`/`.jpegx` chapter parsing, image cropping, local OCR bridge calls, SQLite persistence, and `.xlsx` export generation.
* **Frontend:** **React (JavaScript)** — split-screen web UI with hierarchical navigation, pan/zoom canvas with color-coded rubber-band selection, and dynamic form inputs, bundled locally with zero CDN calls.
* **Database:** **SQLite** — single-file local database requiring minimal setup and few dependencies to store contract field definitions, draft/completed chapter entries, and export state.
* **OCR Engine:** Local offline OCR service (such as **PaddleOCR** or **Tesseract** with Arabic + English support pre-installed locally on the host machine) invoked on cropped image regions.
* **Spreadsheet Export:** Local Node Excel writer library (such as `exceljs` or `xlsx`) generating `.xlsx` files directly on disk/download without external services.

---

## 6. v1 Build Steps

1. **Set up offline Express, React, and SQLite project skeleton:**
Configure the Node/Express server, React frontend bundle with local assets only, and SQLite tables for projects/schemas and extracted chapter rows.


2. **Build filesystem scanner and .jpgx chapter parser:**
Scan the Windows root folder for projects and numbered films (`1..N`), pair `.jpg`/`.jpeg` scans with `.jpgx`/`.jpegx` dividers, and expose chapter/page lists via Express APIs.


3. **Create split-screen viewer and dynamic form:**
Build page/chapter navigation (first/last page, next/prev page, next/prev chapter), wheel/button zoom, dynamic contract inputs, and `Enter`-key confirmation with manual typing always available.


4. **Add color-coded rubber-band crop and local OCR:**
Draw fixed-color rectangles (Red, Green, Purple, Yellow, etc.) on the image, crop the selected region, run offline Arabic/English OCR, and populate the active input for review.


5. **Implement Excel (.xlsx) export:**
Export saved entries from SQLite into `.xlsx` spreadsheets formatted with the contract's dynamic keys and film/chapter/page identifiers for the existing data-entry workflow.

---

## 7. Production LAN Deployment, Requirements & Operations Guide

VIDE v1 is designed to run on one **central Windows host machine** on your company LAN. Once prepared, it runs **100% offline** with zero internet access or external CDNs, and operator workstations connect using a standard web browser.

### 7.1 Supported Server Operating Systems
| Component | Supported Versions | Notes |
| :--- | :--- | :--- |
| **Server OS** | **Windows 10 (64-bit, 19041+)**<br>**Windows 11 (64-bit)**<br>**Windows Server 2019 (64-bit)**<br>**Windows Server 2022 (64-bit)** | **64-bit (x64) Windows is required** for `paddlepaddle` and `sharp` native binaries, Windows NTFS/`UNC` archive access, and the provided `.bat`/PowerShell scripts. |
| **Operator PCs** | Any OS on the LAN (Windows 10/11, macOS, Linux) | Operators only need a supported modern browser on the same local network. |

### 7.2 Supported Browsers & Minimum Versions (Operator PCs)
The frontend uses ES2020+, CSS logical RTL properties (`border-inline-*`, `inset-inline-end`), HTML5 `<input type="date">`, Pointer Events, and `dir="auto"`.

| Browser | Minimum Version | Recommended |
| :--- | :--- | :--- |
| **Google Chrome** | `90+` | Latest stable (Recommended) |
| **Microsoft Edge (Chromium)** | `90+` | Built-in on Windows 10/11 |
| **Mozilla Firefox** | `90+` | Latest ESR / stable |

> [!NOTE]
> Internet Explorer 11 and legacy Edge (< 79) are **not supported**.

### 7.3 Runtime & Dependency Versions
Verified production dependency baseline:

| Runtime / Package | Minimum / Required Version | Verified Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Node.js (x64)** | `>= 22.5.0` (`v24 LTS` recommended) | `v24.14.0` | Express server & built-in `node:sqlite` (`DatabaseSync`) |
| **npm** | `>= 10.0.0` | `11.9.0` | Server & client package management / Vite build |
| **Python (x64)** | `3.10` – `3.12` (`3.12` recommended) | `3.12.1` | Isolated `ocr-service/.venv` for PaddleOCR |
| **express** | `^4.21.2` | `4.22.3` | HTTP server, REST APIs, and static SPA hosting |
| **sharp** | `^0.33.5` | `0.33.5` | EXIF-safe image streaming and region cropping |
| **exceljs** | `^4.4.0` | `4.4.0` | RTL `.xlsx` spreadsheet generation |
| **dotenv / cors** | `^16.4.7` / `^2.8.5` | `16.6.1` / `2.8.6` | Environment configuration & dev CORS |
| **react / react-dom** | `^18.3.1` | `18.3.1` | Offline SPA UI |
| **react-router-dom** | `^6.28.0` | `6.30.6` | Client routing (`/`, `/fields`, `/films/:id`, `/system`) |
| **lucide-react** | `^0.468.0` | `0.468.0` | Bundled offline SVG icons |
| **@fontsource/cairo & inter** | `^5.1.0` | `5.3.1` | Locally bundled Arabic & Latin fonts (zero CDN) |
| **vite / @vitejs/plugin-react** | `^5.4.11` / `^4.3.4` | `5.4.21` / `4.7.0` | Offline static bundle builder (`client/dist`) |
| **paddlepaddle** | `>= 3.0.0` | `3.3.1` | Local deep-learning inference runtime |
| **paddleocr** | `>= 2.9.1` | `3.8.0` | Local bilingual Arabic (`ar`) & English (`en`) OCR |
| **fastapi / uvicorn** | `>= 0.111.0` / `>= 0.30.0` | `0.165.2` / `0.56.0` | Local OCR HTTP worker on `127.0.0.1:8001` |
| **pillow / python-multipart** | `>= 10.4.0` / `>= 0.0.9` | `13.0.0` / `0.0.34` | Image decoding & multipart uploads in Python |

---

### 7.4 Automated Prerequisite Checker & Installer Script

Use [scripts/check-and-setup.ps1](scripts/check-and-setup.ps1) (or double-click [setup-vide.bat](setup-vide.bat)) to inspect what is already installed vs. missing and automatically install missing items.

**Check only (read-only audit, changes nothing):**
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-and-setup.ps1 -CheckOnly
```

**Full automated check, install missing dependencies, build frontend, cache OCR models, and open Firewall (run PowerShell as Administrator):**
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\check-and-setup.ps1 -ConfigureFirewall
```

What the script checks and handles:
1. Confirms 64-bit Windows OS.
2. Checks `node -v` (`>= 22.5.0` required for `node:sqlite`) — installs Node.js LTS via `winget` if missing.
3. Checks `node_modules/`, `client/node_modules/`, and `client/dist/index.html` — runs `npm install`, `npm --prefix client install`, and `npm run build` if missing.
4. Checks Python `3.10–3.12` — installs Python 3.12 via `winget` if missing.
5. Checks `ocr-service/.venv` and imports (`fastapi`, `uvicorn`, `PIL`, `paddle`, `paddleocr`) — creates `.venv` and installs `ocr-service/requirements.txt` if missing.
6. Checks pre-cached Arabic (`arabic_PP-OCRv5_mobile_rec`) and English (`PP-OCRv6_medium_rec`) models under `ocr-service/models/official_models/` — downloads & caches them locally once if missing.
7. Checks `.env` and `ARCHIVE_ROOT` directory accessibility.
8. Checks/creates Windows Defender Firewall inbound rule for TCP port `3000` (`Private` and `Domain` profiles) and prints the server's LAN URLs.

---

### 7.5 Manual Step-by-Step Production Deployment (LAN)

If you prefer setting up the central server manually:

1. **Install Prerequisites (while connected to the internet for initial setup):**
   - Install **Node.js v24 LTS (x64)** (`>= 22.5.0` required).
   - Install **Python 3.12 (x64)** (check *"Add Python to PATH"* during installation).
2. **Install Node Dependencies & Build the Offline Frontend:**
   ```powershell
   npm install
   npm --prefix client install
   npm run build
   ```
   Verify `client/dist/index.html` exists and contains zero external CDN URLs.
3. **Create the Isolated Python OCR Environment:**
   ```powershell
   python -m venv ocr-service\.venv
   .\ocr-service\.venv\Scripts\python.exe -m pip install --upgrade pip
   .\ocr-service\.venv\Scripts\pip.exe install -r ocr-service\requirements.txt
   ```
4. **Pre-Cache Arabic & English PaddleOCR Models (Critical for 100% Offline Use):**
   Run once while online so models download into `ocr-service/models/`:
   ```powershell
   .\ocr-service\.venv\Scripts\python.exe -c "import sys; sys.path.insert(0, 'ocr-service'); import main as m; m.get_engine('ar'); m.get_engine('en')"
   ```
5. **Configure `.env`:**
   Copy `.env.example` to `.env` and set your Windows scan root path:
   ```env
   PORT=3000
   HOST=0.0.0.0
   ARCHIVE_ROOT=D:\ARCHIVE_ROOT
   DB_PATH=./data/vide.db
   OCR_ENGINE=paddle
   OCR_SERVICE_URL=http://127.0.0.1:8001
   OCR_TIMEOUT_MS=20000
   OCR_MODELS_DIR=./ocr-service/models
   ```
   - `ARCHIVE_ROOT` accepts both local drives (`D:\ARCHIVE_ROOT`) and network UNC shares (`\\ScannerServer\ArchiveRoot`).
   - You can also change `ARCHIVE_ROOT` anytime directly from the web UI (**تغيير مسار المشاريع** on the main page or `/system`).
6. **Allow LAN Traffic Through Windows Firewall (Administrator PowerShell):**
   ```powershell
   New-NetFirewallRule -DisplayName "VIDE LAN Web App (TCP 3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private,Domain
   ```

#### Deploying to an Air-Gapped (Completely Offline) Server
If the target production server never touches the internet:
1. Perform Steps 1–4 on an online Windows x64 staging machine with the **exact same Node.js v24 x64 and Python 3.12 x64 versions**.
2. Copy the entire `VIDE/` folder (including `node_modules/`, `client/dist/`, `ocr-service/.venv/`, and `ocr-service/models/`) to the offline server.
3. Adjust `.env` (`ARCHIVE_ROOT`) and add the Firewall rule on the offline server.

---

### 7.6 Starting the Application & Opening It on the LAN

1. **Start the Server:**
   Double-click **`start-vide.bat`** (or run `.\start-vide.bat` from PowerShell):
   - Starts the local **PaddleOCR** FastAPI worker on `http://127.0.0.1:8001`
   - Starts the **Express** server & offline React SPA on `http://0.0.0.0:3000`
   - *(Optional)* To run automatically on Windows boot, schedule `start-vide.bat` via **Windows Task Scheduler** (*Run whether user is logged on or not*) or register both processes with **NSSM**.
2. **Verify Local Diagnostics:**
   On the host machine, open `http://localhost:3000/system` and confirm:
   - **مجلد الأرشيف**: `متاح للقراءة`
   - **محرك PaddleOCR المحلي**: `متصل` (click **تهيئة نماذج العربية والإنجليزية مسبقاً** if you want models pre-loaded in RAM immediately)
   - **قاعدة بيانات SQLite**: `وضع WAL`
   - Copy one of the displayed **LAN URLs** (e.g., `http://192.168.1.50:3000`).
3. **Open from Operator Workstations:**
   On any operator PC connected to the same local network, open Chrome, Edge, or Firefox (`90+`) and navigate to:
   ```text
   http://<server-lan-ip>:3000
   ```
   - Supported image & divider extensions in film folders: `.jpg`/`.jpgx`, `.jpeg`/`.jpegx`, and `.png`/`.pngx`.
   - Select a project -> **إعداد حقول العقد** (choose field names, types such as `نص` / `رقم` / `تاريخ` / `كود`, and OCR language) -> open a film -> draw color-coded boxes or type manually -> press `Enter` to advance fields -> click **تصدير (.xlsx)**.

### 7.7 Running Automated Tests
```powershell
node --test server/tests/chapterParser.test.js server/tests/fieldValidator.test.js server/tests/api.test.js
```