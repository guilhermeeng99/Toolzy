use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use image::imageops::FilterType;
use image::metadata::Orientation;
use image::{DynamicImage, ImageDecoder, ImageFormat, ImageReader, Limits};
use serde::{Deserialize, Serialize};

use crate::ffmpeg::run_ffmpeg;
use crate::output_file::save_new;

/// Resize request from the UI. `mode`: "none" | "px" | "percent".
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResizeOpt {
    pub mode: String,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub percent: Option<f32>,
    #[serde(default)]
    pub keep_aspect_ratio: bool,
}

/// Result of a successful conversion, with sizes for a before/after delta.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConvertResult {
    pub path: String,
    pub in_bytes: u64,
    pub out_bytes: u64,
}

/// Convert an image file on disk to `target` natively and return the saved path +
/// byte sizes. Heavy work runs in Rust — no WASM, no browser memory limits.
///
/// Targets: png, jpg, webp, gif, bmp, tiff. `quality` (1..100) applies to the
/// lossy targets (jpg, webp).
#[tauri::command]
pub async fn convert_image(
    app: tauri::AppHandle,
    path: String,
    target: String,
    quality: Option<u8>,
    resize: Option<ResizeOpt>,
) -> Result<ConvertResult, String> {
    let src = Path::new(&path);
    let in_bytes = std::fs::metadata(src).map(|m| m.len()).unwrap_or(0);

    let mut img = decode_source_image(&app, src).await?;

    if let Some(r) = resize.filter(|r| r.mode != "none") {
        let (w, h) = target_dimensions(img.width(), img.height(), &r);
        img = img.resize_exact(w, h, FilterType::Lanczos3);
    }

    let out = save_beside(&img, src, &target, quality)?;
    let out_bytes = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);

    Ok(ConvertResult {
        path: out.to_string_lossy().to_string(),
        in_bytes,
        out_bytes,
    })
}

/// Encode `img` to `target` in the folder of `src`, as a new file, and return its path.
fn save_beside(
    img: &DynamicImage,
    src: &Path,
    target: &str,
    quality: Option<u8>,
) -> Result<PathBuf, String> {
    // Encode first: the name is only taken once there is a whole picture to put there.
    save_new(&output_path(src, target), &encode(img, target, quality)?)
}

async fn decode_source_image(app: &tauri::AppHandle, src: &Path) -> Result<DynamicImage, String> {
    if is_heic_source(src) {
        decode_heic_with_ffmpeg(app, src).await
    } else {
        decode_upright(src)
    }
}

/// Decode an image the way viewers show it. A phone held upright stores the picture lying
/// down, with a note to turn it that the saved file would not carry over.
pub fn decode_upright(src: &Path) -> Result<DynamicImage, String> {
    let mut decoder = ImageReader::open(src)
        .map_err(|e| format!("open failed: {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("read failed: {e}"))?
        .into_decoder()
        .map_err(|e| format!("decode failed: {e}"))?;
    // `decode()` checks this by itself. A damaged header can ask for more memory than there is,
    // and that would end the whole app.
    Limits::default()
        .reserve(decoder.total_bytes())
        .map_err(|e| format!("decode failed: {e}"))?;
    let turn = decoder.orientation().unwrap_or(Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(decoder).map_err(|e| format!("decode failed: {e}"))?;
    img.apply_orientation(turn);
    Ok(img)
}

/// Decode an image as it is stored. For what ffmpeg made of a HEIC, which it has turned already.
fn decode_standard_image(src: &Path) -> Result<DynamicImage, String> {
    ImageReader::open(src)
        .map_err(|e| format!("open failed: {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("read failed: {e}"))?
        .decode()
        .map_err(|e| format!("decode failed: {e}"))
}

async fn decode_heic_with_ffmpeg(
    app: &tauri::AppHandle,
    src: &Path,
) -> Result<DynamicImage, String> {
    let tmp = temp_png_path(src);
    let args = heic_decode_args(src, &tmp);

    if let Err(e) = run_ffmpeg(app, args).await {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("decode failed: {e}"));
    }

    let decoded = decode_standard_image(&tmp);
    let _ = std::fs::remove_file(&tmp);
    decoded
}

fn heic_decode_args(src: &Path, tmp: &Path) -> Vec<String> {
    vec![
        "-y".to_string(),
        "-i".to_string(),
        src.to_string_lossy().to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-pix_fmt".to_string(),
        "rgba".to_string(),
        "-update".to_string(),
        "1".to_string(),
        tmp.to_string_lossy().to_string(),
    ]
}

fn is_heic_source(src: &Path) -> bool {
    src.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|e| e.eq_ignore_ascii_case("heic") || e.eq_ignore_ascii_case("heif"))
}

fn temp_png_path(src: &Path) -> PathBuf {
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("image");
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!("toolzy-{stem}-{nonce}.png"))
}

const MAX_WEBP_SIDE: u32 = 16_383;

/// The bytes of `img` as a `target` file. JPEG/WebP honor `quality` (1..100); JPEG drops alpha.
pub fn encode(img: &DynamicImage, target: &str, quality: Option<u8>) -> Result<Vec<u8>, String> {
    let mut out = Cursor::new(Vec::new());
    match target {
        "jpg" => {
            let q = quality.unwrap_or(80).clamp(1, 100);
            let rgb = img.to_rgb8(); // JPEG has no alpha channel
            image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, q)
                .encode_image(&rgb)
                .map_err(|e| format!("encode failed: {e}"))?;
        }
        "webp" => {
            let q = f32::from(quality.unwrap_or(80).clamp(1, 100));
            let rgba = img.to_rgba8();
            if rgba.width().max(rgba.height()) > MAX_WEBP_SIDE {
                return Err("encode failed: WebP allows at most 16,383 pixels per side".into());
            }
            // Not `encode`: it panics where this returns the error.
            let data = webp::Encoder::from_rgba(rgba.as_raw(), rgba.width(), rgba.height())
                .encode_simple(false, q)
                .map_err(|e| format!("encode failed: {e:?}"))?;
            return Ok(data.to_vec());
        }
        "png" => write_as(img, ImageFormat::Png, &mut out)?,
        "gif" => write_as(img, ImageFormat::Gif, &mut out)?,
        "bmp" => write_as(img, ImageFormat::Bmp, &mut out)?,
        "tiff" => write_as(img, ImageFormat::Tiff, &mut out)?,
        other => return Err(format!("unsupported target: {other}")),
    }
    Ok(out.into_inner())
}

fn write_as(
    img: &DynamicImage,
    format: ImageFormat,
    out: &mut Cursor<Vec<u8>>,
) -> Result<(), String> {
    if img.write_to(&mut *out, format).is_ok() {
        return Ok(());
    }
    // Not every format takes every kind of pixel: GIF has no plain gray, for one.
    *out = Cursor::new(Vec::new());
    DynamicImage::ImageRgba8(img.to_rgba8())
        .write_to(out, format)
        .map_err(|e| format!("encode failed: {e}"))
}

/// Compute output dimensions from the source size and resize options. Mirrors the
/// former TS logic: never below 1px; percent capped at 100 (no silent upscale).
pub fn target_dimensions(w: u32, h: u32, r: &ResizeOpt) -> (u32, u32) {
    match r.mode.as_str() {
        "percent" => {
            let p = r.percent.unwrap_or(100.0).clamp(1.0, 100.0) / 100.0;
            (scale(w, p), scale(h, p))
        }
        "px" if !r.keep_aspect_ratio => (r.width.unwrap_or(w).max(1), r.height.unwrap_or(h).max(1)),
        "px" => fit_keep_aspect(w, h, r.width, r.height),
        _ => (w.max(1), h.max(1)),
    }
}

/// Fit within the given box, preserving aspect ratio (smaller scale wins); if only
/// one dimension is given, derive the other.
fn fit_keep_aspect(w: u32, h: u32, tw: Option<u32>, th: Option<u32>) -> (u32, u32) {
    let (wf, hf) = (w as f32, h as f32);
    match (tw, th) {
        (Some(tw), Some(th)) => {
            let s = (tw as f32 / wf).min(th as f32 / hf);
            (round_min1(wf * s), round_min1(hf * s))
        }
        (Some(tw), None) => (tw.max(1), round_min1(hf * (tw as f32 / wf))),
        (None, Some(th)) => (round_min1(wf * (th as f32 / hf)), th.max(1)),
        (None, None) => (w.max(1), h.max(1)),
    }
}

fn scale(v: u32, f: f32) -> u32 {
    round_min1(v as f32 * f)
}

fn round_min1(v: f32) -> u32 {
    v.round().max(1.0) as u32
}

/// Output path = source directory + base name + new extension.
pub fn output_path(src: &Path, target: &str) -> PathBuf {
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("image");
    src.with_file_name(format!("{stem}.{target}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn r(mode: &str, w: Option<u32>, h: Option<u32>, p: Option<f32>, keep: bool) -> ResizeOpt {
        ResizeOpt {
            mode: mode.into(),
            width: w,
            height: h,
            percent: p,
            keep_aspect_ratio: keep,
        }
    }

    #[test]
    fn percent_scales_and_caps_at_100() {
        assert_eq!(
            target_dimensions(1000, 500, &r("percent", None, None, Some(50.0), true)),
            (500, 250)
        );
        assert_eq!(
            target_dimensions(1000, 500, &r("percent", None, None, Some(200.0), true)),
            (1000, 500)
        );
    }

    #[test]
    fn px_keep_aspect_one_dimension_derives_the_other() {
        assert_eq!(
            target_dimensions(1000, 500, &r("px", Some(500), None, None, true)),
            (500, 250)
        );
    }

    #[test]
    fn px_keep_aspect_height_only_derives_width() {
        // Only height given → width scales by the same factor (the (None, Some) branch).
        assert_eq!(
            target_dimensions(1000, 500, &r("px", None, Some(250), None, true)),
            (500, 250)
        );
    }

    #[test]
    fn px_keep_aspect_no_dimensions_keeps_source() {
        // Neither dimension given → fall back to the source size (the (None, None) branch).
        assert_eq!(
            target_dimensions(800, 600, &r("px", None, None, None, true)),
            (800, 600)
        );
    }

    #[test]
    fn px_keep_aspect_both_dimensions_fit_inside_box() {
        assert_eq!(
            target_dimensions(1000, 500, &r("px", Some(400), Some(400), None, true)),
            (400, 200)
        );
    }

    #[test]
    fn px_stretch_exact_without_keep_aspect() {
        assert_eq!(
            target_dimensions(1000, 500, &r("px", Some(300), Some(300), None, false)),
            (300, 300)
        );
    }

    #[test]
    fn never_returns_below_one() {
        assert_eq!(
            target_dimensions(1, 1, &r("percent", None, None, Some(1.0), true)),
            (1, 1)
        );
    }

    #[test]
    fn none_keeps_source_size() {
        assert_eq!(
            target_dimensions(800, 600, &r("none", None, None, None, true)),
            (800, 600)
        );
    }

    #[test]
    fn output_path_swaps_extension() {
        assert_eq!(
            output_path(Path::new("/a/b/photo.png"), "jpg"),
            PathBuf::from("/a/b/photo.jpg")
        );
        assert_eq!(
            output_path(Path::new("/a/b/photo.png"), "webp"),
            PathBuf::from("/a/b/photo.webp")
        );
    }

    use crate::test_dir::TestDir;

    fn sample_photo() -> DynamicImage {
        DynamicImage::ImageRgb8(image::RgbImage::from_fn(64, 48, |x, y| {
            image::Rgb([(x * 4) as u8, (y * 5) as u8, 90])
        }))
    }

    /// Regression: a photo taken with the phone upright came out lying on its side.
    #[test]
    fn a_turned_photo_is_saved_upright() {
        use image::ImageEncoder;
        let mut exif = b"II*\0\x08\0\0\0\x01\0".to_vec(); // one note: 0x0112, orientation
        exif.extend([0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]); // 6: turn right
        let mut jpg = Vec::new();
        let mut encoder = image::codecs::jpeg::JpegEncoder::new(&mut jpg);
        encoder.set_exif_metadata(exif).unwrap();
        encoder.encode_image(&sample_photo().to_rgb8()).unwrap();

        let dir = TestDir::new("turned");
        let img = decode_upright(&dir.file("phone.jpg", &jpg)).unwrap();
        assert_eq!((img.width(), img.height()), (48, 64));
        let plain = encode(&sample_photo(), "png", None).unwrap();
        assert_eq!(decode_upright(&dir.file("plain.png", &plain)).unwrap().width(), 64);
    }

    #[test]
    fn a_header_that_asks_for_too_much_is_an_error() {
        let mut png = encode(&sample_photo(), "png", None).unwrap();
        png[16..24].copy_from_slice(&[0x17, 0xd7, 0x84, 0, 0x77, 0x35, 0x94, 0]); // width, height
        let crc = png[12..29].iter().fold(!0u32, |crc, byte| {
            (0..8).fold(crc ^ u32::from(*byte), |c, _| (c >> 1) ^ (0xedb8_8320 & (c & 1).wrapping_neg()))
        });
        png[29..33].copy_from_slice(&(!crc).to_be_bytes());
        let dir = TestDir::new("damaged");
        let error = decode_upright(&dir.file("huge.png", &png)).unwrap_err();
        assert!(error.contains("limit"), "{error}");
    }

    /// Regression: a gray picture could not become a GIF, nor one with transparency a TIFF.
    #[test]
    fn every_kind_of_pixel_reaches_every_format() {
        let photo = sample_photo();
        for img in [
            photo.grayscale(),
            DynamicImage::ImageLumaA8(photo.to_luma_alpha8()),
            DynamicImage::ImageLuma16(photo.to_luma16()),
            DynamicImage::ImageRgba16(photo.to_rgba16()),
        ] {
            for target in ["jpg", "png", "webp", "gif", "bmp", "tiff"] {
                let bytes = encode(&img, target, None).unwrap_or_else(|e| panic!("{target}: {e}"));
                assert_eq!(image::load_from_memory(&bytes).unwrap().width(), 64, "{target}");
            }
        }
    }

    /// Regression: a photo saved in the format it already has replaced its original.
    #[test]
    fn saving_in_the_same_format_keeps_the_original() {
        let dir = TestDir::new("same-format");
        for (name, target, saved) in [
            ("photo.jpg", "jpg", "photo-2.jpg"),
            ("scan.png", "png", "scan-2.png"),
            ("web.webp", "webp", "web-2.webp"),
        ] {
            let src = dir.file(name, b"");
            let original = encode(&sample_photo(), target, Some(95)).unwrap();
            std::fs::write(&src, &original).unwrap();

            let img = decode_standard_image(&src).unwrap().thumbnail(16, 16);
            let out = save_beside(&img, &src, target, Some(40)).unwrap();

            assert_eq!(std::fs::read(&src).unwrap(), original, "{name} was changed");
            assert_eq!(out.file_name().unwrap().to_str().unwrap(), saved);
            assert_eq!(decode_standard_image(&out).unwrap().width(), 16);
        }
    }

    /// Regression: `photo.png` to JPG replaced another photo named `photo.jpg`.
    #[test]
    fn saving_never_replaces_another_file() {
        let dir = TestDir::new("taken-name");
        let src = dir.file("photo.png", b"the source");
        let other = dir.file("photo.jpg", b"another photo");

        for saved in ["photo-2.jpg", "photo-3.jpg"] {
            let out = save_beside(&sample_photo(), &src, "jpg", None).unwrap();
            assert_eq!(out.file_name().unwrap().to_str().unwrap(), saved);
        }
        assert_eq!(std::fs::read(&other).unwrap(), b"another photo");
        assert_eq!(std::fs::read(&src).unwrap(), b"the source");
    }

    #[test]
    fn a_free_name_is_used_as_it_is() {
        let dir = TestDir::new("free-name");
        let src = dir.file("photo.png", b"the source");
        let out = save_beside(&sample_photo(), &src, "webp", None).unwrap();
        assert_eq!(out, dir.path().join("photo.webp"));
        assert_eq!(dir.names(), ["photo.png", "photo.webp"]);
    }

    /// Regression: a picture that could not be encoded left an empty file with its name.
    #[test]
    fn a_picture_that_cannot_be_encoded_takes_no_name() {
        let dir = TestDir::new("failed-save");
        let src = dir.file("photo.png", b"the source");
        // Wider than JPEG (65,535 pixels) and WebP (16,383) allow.
        let too_wide = DynamicImage::new_rgb8(70_000, 1);
        for target in ["jpg", "webp"] {
            assert!(save_beside(&too_wide, &src, target, None).is_err());
            assert_eq!(dir.names(), ["photo.png"], "{target}");
        }
    }

    #[test]
    fn heic_source_matches_case_insensitively() {
        assert!(is_heic_source(Path::new("photo.heic")));
        assert!(is_heic_source(Path::new("photo.HEIF")));
        assert!(!is_heic_source(Path::new("photo.jpg")));
    }

    #[test]
    fn heic_decode_lets_ffmpeg_choose_primary_image() {
        let args = heic_decode_args(Path::new("photo.heic"), Path::new("photo.png"));
        assert!(!args.contains(&"-map".to_string()));
        assert!(args.windows(2).any(|w| w == ["-pix_fmt", "rgba"]));
    }
}
