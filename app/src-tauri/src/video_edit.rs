//! Native video edits via the bundled ffmpeg sidecar: trim, merge, add audio,
//! rotate, mirror, change speed. Each command validates its options, builds the
//! ffmpeg args (pure builders below, unit-tested), runs the sidecar, and returns
//! the saved path: a new file beside the input, except for merge, which asks where to
//! save (so `-y` only ever replaces an empty file or what the user agreed to). The
//! dedicated Video tab; see `docs/specs/video-edit.md`.

use std::path::{Path, PathBuf};

use crate::ffmpeg::{atempo_chain, run_ffmpeg, with_suffix};
use crate::output_file::{fill_new, not_a_source};
use crate::pdf_compress::CompressResult;
use crate::validate::{require_two_videos, valid_speed, valid_trim_range};

/// Lossless trim: fast seek (`-ss` before `-i`) + copy `dur` seconds (`-c copy`).
/// The cut snaps to the nearest keyframe at or before `start`.
fn video_trim_args(path: &str, start: f64, dur: f64, out: &str) -> Vec<String> {
    vec![
        "-y".into(),
        "-ss".into(),
        format!("{start}"),
        "-i".into(),
        path.into(),
        "-t".into(),
        format!("{dur}"),
        "-c".into(),
        "copy".into(),
        out.into(),
    ]
}

/// concat-demuxer list-file body: one `file '<path>'` per input. Backslashes are
/// normalised to `/` and single quotes escaped (`'\''`) so the list parses on every
/// OS. Pure → unit-tested.
fn concat_list(paths: &[String]) -> String {
    paths
        .iter()
        .map(|p| {
            let safe = p.replace('\\', "/").replace('\'', r"'\''");
            format!("file '{safe}'")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Stream-copy concat (clips must share codec/resolution/format).
fn merge_args(list: &str, out: &str) -> Vec<String> {
    vec![
        "-y".into(),
        "-f".into(),
        "concat".into(),
        "-safe".into(),
        "0".into(),
        "-i".into(),
        list.into(),
        "-c".into(),
        "copy".into(),
        out.into(),
    ]
}

/// Replace the video's audio with `audio` (AAC), ending at the shorter stream.
fn add_audio_args(video: &str, audio: &str, out: &str) -> Vec<String> {
    let webm = Path::new(out).extension().is_some_and(|ext| ext.eq_ignore_ascii_case("webm"));
    let codec = if webm { "libopus" } else { "aac" }; // WebM takes no AAC
    vec![
        "-y".into(),
        "-i".into(),
        video.into(),
        "-i".into(),
        audio.into(),
        "-map".into(),
        "0:v:0".into(),
        "-map".into(),
        "1:a:0".into(),
        "-c:v".into(),
        "copy".into(),
        "-c:a".into(),
        codec.into(),
        "-shortest".into(),
        out.into(),
    ]
}

/// `transpose` chain for a clockwise rotation. `None` for unsupported angles.
fn rotate_filter(degrees: u32) -> Option<String> {
    match degrees {
        90 => Some("transpose=1".into()),
        180 => Some("transpose=1,transpose=1".into()),
        270 => Some("transpose=2".into()),
        _ => None,
    }
}

/// Flip filter: horizontal (`hflip`) or vertical (`vflip`). `None` otherwise.
fn mirror_filter(direction: &str) -> Option<&'static str> {
    match direction {
        "horizontal" => Some("hflip"),
        "vertical" => Some("vflip"),
        _ => None,
    }
}

/// Apply a video filter, copying the audio through unchanged (rotate / mirror).
fn filter_args(path: &str, filter: &str, out: &str) -> Vec<String> {
    vec![
        "-y".into(),
        "-i".into(),
        path.into(),
        "-vf".into(),
        filter.into(),
        "-c:a".into(),
        "copy".into(),
        out.into(),
    ]
}

/// `filter_complex` for a speed change: scale video PTS by `1/factor` and retime
/// audio with an `atempo` chain. Assumes the source has an audio track.
fn video_speed_filter(factor: f64) -> String {
    let pts = 1.0 / factor;
    format!("[0:v]setpts={pts}*PTS[v];[0:a]{}[a]", atempo_chain(factor))
}

fn video_speed_args(path: &str, filter: &str, out: &str) -> Vec<String> {
    vec![
        "-y".into(),
        "-i".into(),
        path.into(),
        "-filter_complex".into(),
        filter.into(),
        "-map".into(),
        "[v]".into(),
        "-map".into(),
        "[a]".into(),
        out.into(),
    ]
}

/// Trim a video to `[start, end]` (seconds), lossless. Writes `base-trimmed.<ext>`
/// beside the input. Needs the ffmpeg sidecar.
#[tauri::command]
pub async fn trim_video(
    app: tauri::AppHandle,
    path: String,
    start: f64,
    end: f64,
) -> Result<String, String> {
    valid_trim_range(start, end)?;
    let src = Path::new(&path);
    let fill = |out: String| run_ffmpeg(&app, video_trim_args(&path, start, end - start, &out));
    fill_new(src, &with_suffix(src, "trimmed"), fill).await
}

/// Concatenate `paths` (≥ 2 clips, same format) into `out`. Uses the concat
/// demuxer with `-c copy` via a temp list file (removed afterwards). Needs the
/// ffmpeg sidecar.
#[tauri::command]
pub async fn merge_videos(
    app: tauri::AppHandle,
    paths: Vec<String>,
    out: String,
) -> Result<String, String> {
    require_two_videos(paths.len())?;
    not_a_source(&out, &paths)?;
    let list_path = std::env::temp_dir().join(format!(
        "toolzy-concat-{}.txt",
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0)
    ));
    std::fs::write(&list_path, concat_list(&paths))
        .map_err(|e| format!("could not write merge list: {e}"))?;

    let result = run_ffmpeg(&app, merge_args(&list_path.to_string_lossy(), &out)).await;
    let _ = std::fs::remove_file(&list_path); // best-effort cleanup
    result?;
    Ok(out)
}

/// Replace `video`'s audio with `audio` (AAC, Opus in a WebM; `-shortest`). Writes
/// `base-audio.<ext>` beside the video. Needs the ffmpeg sidecar.
#[tauri::command]
pub async fn add_audio_to_video(
    app: tauri::AppHandle,
    video: String,
    audio: String,
) -> Result<String, String> {
    let src = Path::new(&video);
    let fill = |out: String| run_ffmpeg(&app, add_audio_args(&video, &audio, &out));
    fill_new(src, &with_suffix(src, "audio"), fill).await
}

/// Rotate the video clockwise by `degrees` (90/180/270). Writes
/// `base-rotated.<ext>` beside the input. Needs the ffmpeg sidecar.
#[tauri::command]
pub async fn rotate_video(
    app: tauri::AppHandle,
    path: String,
    degrees: u32,
) -> Result<String, String> {
    let filter = rotate_filter(degrees).ok_or("unsupported rotation")?;
    let src = Path::new(&path);
    let fill = |out: String| run_ffmpeg(&app, filter_args(&path, &filter, &out));
    fill_new(src, &with_suffix(src, "rotated"), fill).await
}

/// Flip the video `"horizontal"` or `"vertical"`. Writes `base-mirrored.<ext>`
/// beside the input. Needs the ffmpeg sidecar.
#[tauri::command]
pub async fn mirror_video(
    app: tauri::AppHandle,
    path: String,
    direction: String,
) -> Result<String, String> {
    let filter = mirror_filter(&direction).ok_or("unsupported mirror direction")?;
    let src = Path::new(&path);
    let fill = |out: String| run_ffmpeg(&app, filter_args(&path, filter, &out));
    fill_new(src, &with_suffix(src, "mirrored"), fill).await
}

/// Change playback speed by `factor` (0.5–2.0); audio retimed (needs an audio
/// track). Writes `base-speed.<ext>` beside the input. Needs the ffmpeg sidecar.
#[tauri::command]
pub async fn change_video_speed(
    app: tauri::AppHandle,
    path: String,
    factor: f64,
) -> Result<String, String> {
    valid_speed(factor)?;
    let src = Path::new(&path);
    let fill = |out: String| run_ffmpeg(&app, video_speed_args(&path, &video_speed_filter(factor), &out));
    fill_new(src, &with_suffix(src, "speed"), fill).await
}

/// CRF (quality; higher = smaller), an optional downscale filter, and audio bitrate
/// per level. Higher level = smaller file. Unknown → balanced. Pure → unit-tested.
fn video_compress_params(level: &str) -> (u8, Option<&'static str>, &'static str) {
    match level {
        "light" => (23, None, "128k"),
        // strong also caps the width to 1280 (height auto + even) for a real shrink on
        // high-res clips; portrait clips (iw < 1280) keep their size, just lower bitrate.
        "strong" => (30, Some("scale=w='min(1280,iw)':h=-2"), "96k"),
        _ => (28, None, "128k"), // balanced (default)
    }
}

/// Build the H.264 (libx264) / AAC compress args for `level` → an `.mp4`. Pure → tested.
fn compress_args(path: &str, level: &str, out: &str) -> Vec<String> {
    let (crf, scale, abr) = video_compress_params(level);
    let mut a = vec!["-y".into(), "-i".into(), path.into()];
    if let Some(filter) = scale {
        a.push("-vf".into());
        a.push(filter.into());
    }
    a.extend([
        "-c:v".into(),
        "libx264".into(),
        "-crf".into(),
        crf.to_string(),
        "-preset".into(),
        "medium".into(),
        "-c:a".into(),
        "aac".into(),
        "-b:a".into(),
        abr.into(),
        "-movflags".into(),
        "+faststart".into(), // moov atom up front → uploads/preview start sooner
        out.into(),
    ]);
    a
}

/// Output path beside the input, always `.mp4`: `clip.mkv` → `clip-compressed.mp4`.
/// Pure → unit-tested.
fn compressed_out(src: &Path) -> PathBuf {
    let stem = src.file_stem().and_then(|s| s.to_str()).unwrap_or("video");
    src.with_file_name(format!("{stem}-compressed.mp4"))
}

/// Re-encode a video smaller (H.264/AAC `.mp4`) at `level` (`light`→`strong`). Writes
/// `<base>-compressed.mp4` beside the input (no save dialog, like the other video edits);
/// returns before/after byte sizes. Needs the ffmpeg sidecar.
#[tauri::command]
pub async fn compress_video(
    app: tauri::AppHandle,
    path: String,
    level: String,
) -> Result<CompressResult, String> {
    let src = Path::new(&path);
    let fill = |out: String| run_ffmpeg(&app, compress_args(&path, &level, &out));
    let out = fill_new(src, &compressed_out(src), fill).await?;
    let before = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let after = std::fs::metadata(&out).map(|m| m.len()).unwrap_or(0);
    Ok(CompressResult { path: out, before, after })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trim_seeks_before_input_and_copies() {
        let a = video_trim_args("in.mp4", 2.0, 5.0, "out.mp4");
        let ss = a.iter().position(|s| s == "-ss").unwrap();
        let i = a.iter().position(|s| s == "-i").unwrap();
        assert!(ss < i); // fast seek
        assert!(a.contains(&"copy".to_string()));
        assert!(a.contains(&"5".to_string())); // duration = end - start
    }

    #[test]
    fn concat_list_one_line_per_path() {
        let body = concat_list(&["/a/b.mp4".into(), "c:\\d\\e.mp4".into()]);
        assert_eq!(body, "file '/a/b.mp4'\nfile 'c:/d/e.mp4'");
    }

    #[test]
    fn concat_list_escapes_single_quotes() {
        let body = concat_list(&["/a'b.mp4".into()]);
        assert_eq!(body, r"file '/a'\''b.mp4'");
    }

    #[test]
    fn merge_args_use_concat_demuxer_copy() {
        let a = merge_args("list.txt", "out.mp4");
        assert!(a.contains(&"concat".to_string()));
        assert!(a.contains(&"copy".to_string()));
        assert!(a.contains(&"-safe".to_string()));
    }

    #[test]
    fn add_audio_maps_video_and_audio() {
        let a = add_audio_args("v.mp4", "a.mp3", "out.mp4");
        assert!(a.contains(&"0:v:0".to_string()));
        assert!(a.contains(&"1:a:0".to_string()));
        assert!(a.contains(&"-shortest".to_string()));
        assert!(a.contains(&"aac".to_string()));
        let webm = add_audio_args("v.webm", "a.mp3", "v-audio.WEBM");
        assert!(webm.contains(&"libopus".to_string()) && !webm.contains(&"aac".to_string()));
    }

    #[test]
    fn rotate_filter_maps_degrees() {
        assert_eq!(rotate_filter(90).as_deref(), Some("transpose=1"));
        assert_eq!(rotate_filter(180).as_deref(), Some("transpose=1,transpose=1"));
        assert_eq!(rotate_filter(270).as_deref(), Some("transpose=2"));
        assert_eq!(rotate_filter(45), None);
    }

    #[test]
    fn mirror_filter_maps_direction() {
        assert_eq!(mirror_filter("horizontal"), Some("hflip"));
        assert_eq!(mirror_filter("vertical"), Some("vflip"));
        assert_eq!(mirror_filter("diagonal"), None);
    }

    #[test]
    fn video_speed_filter_scales_pts_and_tempo() {
        assert_eq!(
            video_speed_filter(2.0),
            "[0:v]setpts=0.5*PTS[v];[0:a]atempo=2[a]"
        );
    }

    #[test]
    fn video_speed_args_map_filter_outputs() {
        let a = video_speed_args("in.mp4", "f", "out.mp4");
        assert!(a.contains(&"-filter_complex".to_string()));
        assert!(a.contains(&"[v]".to_string()));
        assert!(a.contains(&"[a]".to_string()));
    }

    #[test]
    fn video_compress_params_decrease_with_level() {
        assert_eq!(video_compress_params("light"), (23, None, "128k"));
        assert_eq!(video_compress_params("balanced"), (28, None, "128k"));
        let (crf, scale, abr) = video_compress_params("strong");
        assert_eq!((crf, abr), (30, "96k"));
        assert!(scale.is_some(), "strong downscales");
    }

    #[test]
    fn video_compress_params_unknown_is_balanced() {
        assert_eq!(video_compress_params("nonsense"), (28, None, "128k"));
    }

    #[test]
    fn compress_args_h264_crf_faststart() {
        let a = compress_args("in.mkv", "balanced", "out.mp4");
        assert!(a.contains(&"libx264".to_string()));
        assert!(a.windows(2).any(|w| w[0] == "-crf" && w[1] == "28"));
        assert!(a.contains(&"+faststart".to_string()));
        assert!(!a.contains(&"-vf".to_string())); // balanced keeps resolution
    }

    #[test]
    fn compress_args_strong_downscales() {
        let a = compress_args("in.mp4", "strong", "out.mp4");
        assert!(a.contains(&"-vf".to_string()));
        assert!(a.windows(2).any(|w| w[0] == "-crf" && w[1] == "30"));
    }

    #[test]
    fn compressed_out_is_mp4_beside_input() {
        assert_eq!(compressed_out(Path::new("/a/clip.mkv")), PathBuf::from("/a/clip-compressed.mp4"));
        assert_eq!(compressed_out(Path::new("/a/v.mp4")), PathBuf::from("/a/v-compressed.mp4"));
    }
}
