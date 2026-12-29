# Image Conversion Feature Spec

> **Status**: Shipped (native). PNG/JPG/WebP/GIF/BMP/TIFF + HEIC/HEIF input, resize/quality, batch, drag-drop.
> AVIF/JPEG-XL planned.
> **Last updated**: 2026-12-29
> **Environment**: desktop (native)

Convert and resize images natively on the user's machine. Pick or drop one or many files,
choose a target format and options; each file is read, converted in Rust, and written beside
the source. Nothing is uploaded.

**Scope decisions:**

- **Raster only.** PNG, JPG, WebP, GIF, BMP, TIFF today; HEIC/HEIF decode-only; AVIF/JPEG-XL later.
- **Native.** `image` crate for decode + most encodes; `webp` crate (libwebp) for lossy WebP; bundled `ffmpeg` decodes HEIC/HEIF input into the same Rust pipeline.
- **Batch in / files out.** Multiple files convert sequentially; each gets its own status.
- **No editing** (crop/rotate/filters) in V1.

---

## 1. Supported Formats

Decode: anything `image` reads (incl. webp/avif/ico input), plus HEIC/HEIF via bundled
`ffmpeg`. Encode (targets): `png`, `jpg`, `webp`, `gif`, `bmp`, `tiff`. The picker also
accepts `jpeg`/`tif`/`ico`/`heic`/`heif` as input; `ico`, `heic`, and `heif` are
**decode-only** (not output targets).

- **png / gif / bmp / tiff** — `image` crate, lossless.
- **jpg** — `image` `JpegEncoder` with quality (drops alpha; no transparency).
- **webp** — `webp` crate (libwebp), lossy with quality.
- **heic / heif** — decode-only through the bundled `ffmpeg` sidecar, then encode normally.
- **avif / jxl** — planned (`ravif` / `jpegxl-rs`; heavy native encoders).

---

## 2. Engine Contract (Rust command)

```rust
// app/src-tauri/src/image_convert.rs (command + pure helpers, cargo-tested)
#[derive(Deserialize)] struct ResizeOpt {           // serde rename_all = camelCase
  mode: String,            // "none" | "px" | "percent"
  width: Option<u32>, height: Option<u32>,
  percent: Option<f32>, keep_aspect_ratio: bool,
}
#[derive(Serialize)] struct ConvertResult { path: String, in_bytes: u64, out_bytes: u64 }

#[tauri::command]
async fn convert_image(
  app: tauri::AppHandle,
  path: String, target: String, quality: Option<u8>, resize: Option<ResizeOpt>,
) -> Result<ConvertResult, String>;
```

- Reads `path`, applies resize (Lanczos3), encodes to `target`, writes `base.<ext>` beside the
  source (`base-2.<ext>` if that name is taken), returns the path + byte sizes.
- Errors are short strings: `open failed`, `decode failed`, `encode failed`, `save failed`, `unsupported target`.
- Pure helpers `target_dimensions` / `output_path` are unit-tested (`cargo test`), and so is
  `output_file.rs`, which picks the free name on disk.

UI wrapper: `app/src/lib/convert.ts` → `invoke<ConvertResult>("convert_image", …)`.

---

## 3. Business Rules

1. **Output format** = `target`; extension matches the encoded bytes.
2. **Quality** applies to lossy targets (`jpg`, `webp`), 1..100, default 80; ignored otherwise.
3. **Resize `none`** keeps source size; **`percent`** scales by 1..100 (capped — no upscale);
   **`px` keep-aspect** fits within the box (one dim derives the other); **`px` no keep-aspect**
   stretches to exact W×H. Never below 1px.
4. **Output filename** = source base name + new extension, written in the source directory. **An
   existing file is never written over**, whether it is the source itself (JPG → JPG), another photo
   or an earlier result: the new file becomes `base-2.<ext>`, `base-3.<ext>`, … A failed conversion
   leaves no file behind. Every tool that names its own output follows this rule, through
   `output_file.rs`. Two kinds do not: a tool with a save dialog writes where the user said, and a
   download is named and written by yt-dlp ([media-download.md](media-download.md)).
5. **JPG from a transparent source** drops alpha (no transparency in JPEG).
   **A photo is saved upright**: the turn that a phone notes in the EXIF data is applied to the
   picture, since the result does not carry that note. Images → PDF and the previews do the same
   (`decode_upright`).
6. **Batch** runs sequentially; one failure doesn't stop the rest — each row shows its result.

---

## 4. UI (`Image` tab)

- Options card: target pills, quality slider (lossy only), resize (none/percent/px + keep-aspect).
- Drop zone: native OS drag-drop or click → multi-select. Accepts the image extensions.
- File list: per file → name, status (Working/Done), and `in → out` size with a delta and the name
  of the saved file. Clear.

---

## 5. Edge Cases

| Scenario | Expected |
|---|---|
| Non-image / unsupported target | `Err` on that row; others continue |
| Corrupt image | `decode failed` on that row |
| Same source & target format | re-encodes (acts as compress/resize) into `base-2.<ext>`; the source stays as it was (`photo.jpeg` gives `photo.jpg`, a free name) |
| Picture over 16,383 px on a side to WebP | `Err` that names the limit of the format; no file |
| Disk full, or the app closed halfway | the picture is encoded before its name is taken, so at worst the last write is cut short; an error removes the file |
| Name already taken by another file | that file stays; the result gets the next free number |
| Converting the same file again | one more numbered file, never a replaced one |
| Huge batch | sequential; each row independent |

---

## 6. Testing Checklist

- **Rust (unit)**: `target_dimensions` (percent cap, px keep-aspect one/both dims, stretch,
  min 1px), `output_path` extension swap, the source and other files kept (rule 4), nothing left
  after a failure. (HEIC decode verified via real runs.)
- **Manual**: each target produces a valid file; quality affects jpg/webp size; resize modes.

---

## 7. Out of Scope (V1)

- AVIF / JPEG-XL output (planned). Editing (crop/rotate/filters). Metadata controls. Animated
  output. SVG/vector.
