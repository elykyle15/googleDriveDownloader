# Google Drive Downloader & Lister

An elegant, high-performance desktop application designed to recursively browse, download, and export metadata lists from your Google Drive (including Shared Drives and deeply nested folders) directly to your local computer.

---

## 🌟 Quick Start for Non-Technical Users

If you received a pre-built version of this software (such as a `.dmg` file for macOS or an `.exe` file for Windows), follow these simple steps to install it. **No coding or command-line knowledge is required!**

### Installing on Windows
1. Double-click the downloaded `.exe` installer.
2. If Windows Defender shows a warning stating *"Windows protected your PC"* (common for newly compiled, independent software), click **More Info** and then click **Run anyway**.
3. Follow the installation prompts. The application will launch automatically.

### Installing on macOS
1. Double-click the downloaded `.dmg` file.
2. Drag the **G-Drive Downloader** icon into your **Applications** folder.
3. Open your Applications folder and locate **G-Drive Downloader**.
4. **Important**: Because the application is self-published and not signed with an Apple Developer account, macOS Gatekeeper may block it. To open it:
   * **Right-click** (or Control-click) the application icon and select **Open**.
   * In the confirmation dialog that appears, click **Open** again.
Or:
   * Go to **Settings > Privacy & Security** and click on **Open Anyway**.

---

## 🔑 1. How to Setup Google Credentials (One-Time Setup)

To allow the application to connect to Google Drive securely, you need to create your own credentials using Google Cloud Platform (GCP). This is a completely free, one-time setup that takes about 5 minutes:

### Step 1: Create a Google Cloud Project
1. Open your web browser and go to the [Google Cloud Console](https://console.cloud.google.com/).
2. Log in with your Google account.
3. Click the project dropdown at the top-left corner (next to the Google Cloud logo) and click **New Project**.
4. Give your project a name (e.g., `My Drive Downloader`) and click **Create**.
5. Wait a few seconds for the project to be created, click the notification bell in the top-right, and click **Select Project** (or use the project dropdown at the top to select it).

### Step 2: Enable the Google Drive API
1. Click the main menu button (three horizontal lines) in the top-left corner of the console.
2. Go to **APIs & Services** > **Library**.
3. In the search bar, type `Google Drive API` and press Enter.
4. Click on **Google Drive API** in the search results.
5. Click the blue **Enable** button.

### Step 3: Configure the OAuth Consent Screen
1. Click the main menu button and go to **APIs & Services** > **OAuth consent screen**.
2. Configure the Google Auth Platform by clicking **Get started**.
3. Fill in the required basic fields:
   * **App name**: `Drive Downloader`
   * **User support email**: Choose your email address.
4. Click **Next**
5. Select **User Type**:
   * Choose **External** (standard for personal Gmail accounts) and click **Create**.
     *(If you are on an enterprise Google Workspace domain, you may also choose **Internal** to skip verification screens).*
6. For **Developer contact information**: Enter your email address.
7. Agree to the Google API Services User Data Policy and click **Continue**.
8. Click **Create**.

### Step 3.5: Add Test Users (Crucial for Personal Gmail Accounts)
> [!IMPORTANT]
> If you are using a personal `@gmail.com` account (External user type), Google restricts OAuth access until you explicitly register your email as a test user. If you skip this, you will receive an *Access Blocked: Project has not been configured* error during login.
> 
> 1. In the left-hand sidebar, navigate to **APIs & Services** > **OAuth consent screen** (or click **OAuth** if using the new Google Auth Platform UI).
> 2. Click on the **Audience** tab or scroll down to the **Test users** section.
> 3. Click the **+ Add Users** button.
> 4. Enter your own Gmail address (the one you plan to log in with).
> 5. Click **Save**.

### Step 4: Generate and Download credentials
1. Navigate to **APIs & Services** > **Credentials** from the left-hand sidebar.
2. Click **+ Create Credentials** at the top of the page, then select **OAuth client ID**.
3. Set the **Application type** dropdown to **Desktop app**. 
   > [!IMPORTANT]
   > You must select **Desktop app** here. Do not choose "Web application". The application runs locally and uses dynamic redirection ports; a Web application client will reject these and cause login failures.
4. In the Name field, enter `Drive Downloader Client` (or any name you prefer).
5. Click **Create**.
6. An "OAuth client created" popup will appear. Click the **Download JSON** to down the credential file.
7. It will download a file named something like `client_secret_xxxx.json`. **Keep this file safe!**

---

## ⚙️ 2. Loading Settings & Saving Configuration

Before using the downloader or lister, you need to plug in your downloaded credentials and select your default save preferences in the **Settings** module.

1. Launch the **G-Drive Downloader** application.
2. Click the **Settings** tab in the left-hand sidebar navigation.
3. Under **1. GCP Configuration**:
   * Click the **Import Credentials JSON** button.
   * Select the `client_secret_xxxx.json` file you downloaded in the steps above. The application will automatically parse it and fill in your **OAuth Client ID** and **OAuth Client Secret**!
4. Under **2. Download Settings**:
   * Click the **Select Folder** button next to "Save Folder Path" to choose where you want files to be saved on your computer.
   * Customize other settings as desired:
     * **Organize downloads in timestamped folders**: If enabled, every download creates a fresh subfolder (e.g. `2026-06-11_22-48-11/DriveName`). If disabled (recommended), files sync directly to `[Save Folder]/DriveName`, which enables resuming interrupted downloads and performing quick incremental updates.
     * **Save shortcuts as link files (.url)**: Toggle whether Google Drive shortcuts are downloaded as `.url` web shortcuts or resolved to retrieve the actual target files.
     * **Append Document ID for duplicate names in the same directory** *(Always On)*: Automatically appends the Google Drive ID (e.g. `Report_1A2b3C4d.docx`) whenever multiple files or folders in the same Drive directory resolve to the same local name, preventing overwrites and folder collisions.
       * **Append Document ID to all downloaded files and folders**: Optional sub-setting (off by default) that appends the Google Drive ID to every downloaded file and subfolder while keeping the top-level root folder name plain.
     * **Google Workspace Export Formats**: Choose export formats (e.g. PDF, Word, Excel, PowerPoint, PNG) for Google Docs, Sheets, Slides, and Drawings.
5. Click the blue **Save All Settings** button at the bottom right. A success toast will appear confirming your settings are saved.

---

## 🚀 3. How to Use the Downloader

The **Downloader** is used to browse files on Google Drive and selectively download them to your computer while preserving the original folder structure.

### Step 1: Connect to Google Drive
1. Click the **Connect Drive** tab in the sidebar.
2. Click the **Sign in with Google** button.
3. Your default web browser will open an authentication screen:
   * Select the Google account you added as a test user.
   * A warning screen saying *"Google hasn't verified this app"* will appear with a prominent blue **"Back to safety"** button (this is normal for custom private credentials). Do **not** click *"Back to safety"*. Instead, click **Advanced** at the bottom, and then click **Go to Drive Downloader (unsafe)** (or **Continue**) to proceed.
   * Click **Allow** on the permissions screen.
4. Once your browser displays *"Authentication Successful!"*, you can close the browser tab. Return to the app, where the status pill in the bottom-left sidebar will change to a green **Connected**.

### Step 2: Select a Drive/Folder to Explore
In the **Select Source Drive** panel, select one of the following methods to explore:
* **Custom ID**: Paste a specific Google Shared Drive ID or Folder ID (you can copy this ID directly from the URL in your web browser when viewing the folder). Leave it blank or enter `root` to browse your personal "My Drive". Click **Explore**.
* **My Shared Drives**: Click this tab to automatically fetch and select from a dropdown list of Shared Drives your account has access to. Click **Explore Selected Drive**.

### Step 3: Browse and Select in the Drive Explorer
The app will automatically navigate to the **Drive Explorer** tab:
* Expand folders by clicking the arrow icons `>` to load contents dynamically.
* Check the checkboxes next to the files or folders you want to download. 
  * Checking a folder automatically selects all items inside it.
  * You can expand a folder and uncheck specific subfolders or files to exclude them from the download queue.
* Click **Select All**, **Expand All**, or **Collapse All** at the top right to manage large listings.
* Review the total selection count and destination path at the bottom.
* Click the blue **Start Download** button.

### Step 4: Monitor the Download Queue
The app will take you to the **Downloads** tab:
* View overall progress, active speed (MB/s), and file count.
* Monitor individual files in the queue list. File statuses will update in real-time:
  * `Pending`: Waiting in queue.
  * `Downloading`: Active transfer.
  * `Completed`: File successfully downloaded.
  * `Up to date`: File was skipped because a matching, identical file already exists locally (speeding up syncs).
* Click the **Cancel Download** button at any time to halt the operation safely.

---

## 📊 4. How to Use the Lister (Drive Lister)

The **Drive Lister** tab allows you to recursively scan any Google Drive folder or Shared Drive and export a complete metadata list of all files, folders, and ownership structures directly to a CSV file. It is optimized to stream data directly to disk, handling folders containing up to **800,000+ files** without high memory usage.

### How to Scan and Export:
1. Go to the **Drive Lister** tab in the sidebar.
2. Select one of the targeting tabs:
   * **Custom ID**: Paste a specific Google Shared Drive ID or Folder ID (leave blank or enter `root` to catalog your personal "My Drive"). Click **Start Scan**.
   * **My Shared Drives**: Select from a dynamically loaded dropdown list of Shared Drives your account has access to. Click **Start Scan Selected Drive**.
3. **Select CSV Save Location**: A system dialog will pop open immediately. Choose the folder and filename (e.g. `my_drive_inventory.csv`) on your computer where you want the spreadsheet saved, and click **Save**.
5. **Monitor Progress**: The scan begins streaming results directly to your disk. You will see real-time updates:
   * **Items found**: Total files and folders crawled.
   * **Folders Scanned**: Total directories visited.
   * The navigation sidebar locks during the scan to prevent accidental page transitions. You can abort the scan at any time by clicking **Cancel Scan**.
6. **Access Results**: When the progress bar hits 100% and displays *Export Completed Successfully*, open the generated CSV file in Microsoft Excel, Google Sheets, or any spreadsheet software.

### CSV Export Fields:
The exported CSV file contains the following columns for every item found:
* `ID`: The unique Google Drive file or folder ID.
* `Name`: The name of the file or folder.
* `Relative Path`: The clean path of the file relative to your target folder (useful for understanding layout).
* `Type`: Whether the item is a `File` or `Folder`.
* `Mime Type`: The formal internet media type (e.g. `application/vnd.google-apps.document` or `image/jpeg`).
* `Size (Bytes)`: The size of the file (folders show blank).
* `Owner Name`: The display name of the primary owner.
* `Owner Email`: The email address of the owner.
* `Created Time`: The timestamp showing when the item was created.
* `Modified Time`: The timestamp showing when it was last updated.
* `Parent ID`: The ID of the containing folder.
* `Drive Link`: A direct URL that opens the specific file in your web browser.

---

## ⚙️ Advanced Features & Technical Architecture

### 1. Large-Scale Optimizations (Downloader)
* **Atomic Temp Writes**: Files are downloaded with a `.tmp` suffix. Once a download reaches 100% and passes checksum verification, it is atomically renamed to its final name. This prevents interrupted transfers from leaving corrupt or partial files that might be mistaken as complete on subsequent runs.
* **Auto-Resuming & Syncing**: By disabling timestamped folders, the downloader compares local file sizes with Google Drive metadata. Identical files are marked `Up to date` and skipped, allowing you to run sync operations repeatedly to fetch only new or modified files.
* **Throttling & Backoffs**: The downloader is configured to run up to **3 concurrent downloads** in parallel. It handles Google API rate limits (`429` / `503` throttling) using exponential backoff retries (retrying up to 3 times, doubling delay intervals between attempts).

### 2. Deep Crawler Optimizations (Lister)
* **High-Throughput Parallelism**: The listing engine runs a concurrency pool of **8 parallel workers** that recursively traverse the drive tree, boosting throughput.
* **Memory Protection (O(1) Streaming)**: Unlike typical scripts that hold the entire folder hierarchy in memory before writing, this app streams rows directly to the CSV file as they are returned from Google APIs, maintaining a minimal memory footprint even when scanning millions of files.
* **Circular Link Protection**: Keeps track of scanned folder IDs to prevent infinite loops if Google Drive folder shortcuts point back to parent folders.

### 3. File and Shortcut Resolution
* **Google Drawings**: Exported as `.png` (default) or `.pdf`.
* **Google Sites, Forms, Maps, Scripts**: These items cannot be downloaded for offline use. The downloader gracefully creates a local internet shortcut (`.url`) file. Double-clicking it opens the item in your web browser.
* **Shortcut Resolution**: Folder and file shortcuts are resolved to target IDs and downloaded as regular structures, preserving the layout of the source drive.

---

## 💻 Developer Guide (Running from Source)

If you want to run or package the application manually, follow these instructions.

### Prerequisites
* [Node.js](https://nodejs.org/) (v16 or higher recommended)
* npm (comes bundled with Node.js)

### Installation & Execution
1. Clone this repository to your local computer.
2. Open your terminal in the repository directory and run:
   ```bash
   npm install
   ```
3. Start the application in development mode:
   ```bash
   npm start
   ```

### Building Installers
We use `electron-builder` to package the app.

* **Build for macOS (Universal/Apple Silicon)**:
  ```bash
  npm run dist
  ```
* **Build for Intel-based Macs** (from Apple Silicon):
  ```bash
  npm run dist -- --x64
  ```
* **Build for Windows (.exe installer)**:
  ```bash
  npx electron-builder --win --x64
  ```
  *(Note: Cross-compilation for Windows from macOS is supported but may require Wine).*

Finished packages will be saved in the `dist/` directory.

---

## 📜 Third-Party Licenses & Attributions

This project is built using the following open-source software, libraries, and resources:

* **[Electron](https://github.com/electron/electron)** (MIT License) - Desktop application framework.
* **[Google APIs Node.js Client](https://github.com/googleapis/google-api-nodejs-client)** (Apache 2.0 License) - Interface for Google Workspace APIs.
* **[Electron Builder](https://github.com/electron-userland/electron-builder)** (MIT License) - Packaging and distribution compiler.
* **[Plus Jakarta Sans Font](https://github.com/tokotype/PlusJakartaSans)** (SIL Open Font License 1.1) - Sans-serif typography.
* **[Outfit Font](https://github.com/OutfitCo/Outfit-Font)** (SIL Open Font License 1.1) - Geometric display typography.
* **[Lucide Icons](https://github.com/lucide-icons/lucide)** (ISC License) - Modern clean SVG icons.

