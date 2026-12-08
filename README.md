# VIDE
Visual Indexing &amp; Data Extraction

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
Export saved entries from SQLite into `.xlsx` spreadsheets formatted with the contract's dynamic keys and film/chapter/page identifiers for the existing data-entry workflow. please make me an implmentation plan to make this project.include in it the pages you will make , what it will contain of, the requests you will make. how the user should navigate the system. all the stuff neaded to make it work.