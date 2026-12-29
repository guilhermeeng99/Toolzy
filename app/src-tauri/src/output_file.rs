//! How a tool that names its own result saves it: as a new file, never over a file that is
//! already there. (Only a download is not saved here: yt-dlp names and writes it.)
//!
//! A taken name can be the source itself (JPG → JPG), an earlier result, or something
//! else of the user's (`notes.txt` next to the `notes.mp3` being transcribed), and the
//! app cannot tell those apart. So the new file takes the next free name: `photo-2.jpg`.
//! The tools that ask for the name in a save dialog write where they are told.

use std::fs::File;
use std::future::Future;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use crate::ffmpeg::with_suffix;

/// Save `bytes` as a new file named `wanted`, or the next free name, and return its path.
pub fn save_new(wanted: &Path, bytes: &[u8]) -> Result<PathBuf, String> {
    let out = claim(wanted)?;
    let filled = std::fs::write(&out, bytes).map_err(|e| format!("save failed: {e}"));
    settle(out, filled)
}

/// The same for a program that writes the file itself. `fill` gets the path to write and
/// starts the program, which has to accept that an empty file is already there.
pub async fn fill_new<F: Future<Output = Result<(), String>>>(
    src: &Path,
    wanted: &Path,
    fill: impl FnOnce(String) -> F,
) -> Result<String, String> {
    // Asked first: the claim could put an empty file in the place of a missing source,
    // and ffmpeg would call the source corrupt.
    if !src.is_file() {
        return Err(format!("file not found: {}", src.display()));
    }
    let out = claim(wanted)?;
    let filled = fill(out.to_string_lossy().to_string()).await;
    settle(out, filled).map(|out| out.to_string_lossy().to_string())
}

/// For the tools that join files into one the user names: refuse a name that is one of
/// `sources`, or the program would empty that file while it still has to read it.
pub fn not_a_source(out: &str, sources: &[String]) -> Result<(), String> {
    let same = |a: &str, b: &str| match (Path::new(a).canonicalize(), Path::new(b).canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false, // one of them is not there
    };
    if sources.iter().any(|source| same(source, out)) {
        return Err("That is one of the files being joined. Please choose another name.".into());
    }
    Ok(())
}

/// Save a numbered set of new files (the pages of a PDF) and return their paths. `names`
/// lists the files of a set called `stem`; `bytes` makes the next one. When any of them is
/// there already the whole set is called `stem-2`, so its files stay together.
pub fn save_set(
    stem: &str,
    names: impl Fn(&str) -> Vec<PathBuf>,
    mut bytes: impl FnMut(usize) -> Result<Vec<u8>, String>,
) -> Result<Vec<String>, String> {
    let mut set = names(stem);
    let mut number = 1;
    while set.iter().any(|path| path.exists()) {
        number += 1;
        set = names(&format!("{stem}-{number}"));
    }
    let mut saved: Vec<PathBuf> = Vec::with_capacity(set.len());
    for (index, wanted) in set.iter().enumerate() {
        match bytes(index).and_then(|bytes| save_new(wanted, &bytes)) {
            Ok(path) => saved.push(path),
            Err(e) => {
                // Half a set is no use, and would keep the good names from the next try.
                for path in &saved {
                    let _ = std::fs::remove_file(path);
                }
                return Err(e);
            }
        }
    }
    Ok(saved.iter().map(|path| path.to_string_lossy().to_string()).collect())
}

/// Create the empty file a tool will fill, and return its path: `wanted`, or `name-2.ext`,
/// `name-3.ext`, … when that name is taken. Creating the file is also the check, so the
/// disk decides whether `photo.JPG` and `photo.jpg` are the same file.
fn claim(wanted: &Path) -> Result<PathBuf, String> {
    let mut out = wanted.to_path_buf();
    let mut number = 1;
    while let Err(e) = File::create_new(&out) {
        if e.kind() != ErrorKind::AlreadyExists {
            return Err(format!("save failed: {e}"));
        }
        number += 1;
        out = with_suffix(wanted, &number.to_string());
    }
    Ok(out)
}

/// The path of the claimed file, or the error with that file removed. It is ours and
/// unfinished, and would keep the good name from the next try.
fn settle(out: PathBuf, filled: Result<(), String>) -> Result<PathBuf, String> {
    if filled.is_err() {
        let _ = std::fs::remove_file(&out);
    }
    filled.map(|()| out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_dir::TestDir;

    #[test]
    fn a_taken_name_gets_a_number() {
        let dir = TestDir::new("output-taken");
        let wanted = dir.file("notes.txt", b"mine");
        let saved = [save_new(&wanted, b"one").unwrap(), save_new(&wanted, b"two").unwrap()];
        assert_eq!(saved, [dir.path().join("notes-2.txt"), dir.path().join("notes-3.txt")]);
        assert_eq!(std::fs::read(&wanted).unwrap(), b"mine");
        assert_eq!(std::fs::read(&saved[1]).unwrap(), b"two");
    }

    /// Fill `wanted` with a stand-in for ffmpeg that writes "new" into it, or fails halfway.
    fn fill(src: &Path, wanted: &Path, works: bool) -> Result<String, String> {
        tauri::async_runtime::block_on(fill_new(src, wanted, |out| async move {
            std::fs::write(out, "new").unwrap();
            works.then_some(()).ok_or("ffmpeg failed.".into())
        }))
    }

    /// Regression: a second trim of the same clip replaced the first one.
    #[test]
    fn a_program_never_writes_over_another_file() {
        let dir = TestDir::new("output-program");
        let src = dir.file("clip.mp4", b"source");
        let taken = dir.file("clip-trimmed.mp4", b"the first cut");
        let out = fill(&src, &taken, true).unwrap();
        assert_eq!(out, dir.path().join("clip-trimmed-2.mp4").to_string_lossy());
        assert_eq!(std::fs::read(out).unwrap(), b"new");
        assert_eq!(std::fs::read(&taken).unwrap(), b"the first cut");
    }

    /// Regression: joining two videos into the name of one of them destroyed it.
    #[test]
    fn a_source_is_no_place_for_the_result() {
        let dir = TestDir::new("output-source");
        let path = |name: &str| dir.path().join(name).to_string_lossy().to_string();
        let sources = [path("a.mp4"), path("b.mp4")];
        dir.file("a.mp4", b"a");
        dir.file("b.mp4", b"b");
        dir.file("old.mp4", b"replaced, as the user agreed");
        assert!(not_a_source(&path("b.mp4"), &sources).is_err());
        assert!(not_a_source(&path("./a.mp4"), &sources).is_err());
        assert!(not_a_source(&path("old.mp4"), &sources).is_ok());
        assert!(not_a_source(&path("new.mp4"), &sources).is_ok());
    }

    /// Regression: the pages of a PDF replaced the ones of an earlier run.
    #[test]
    fn a_set_stays_together_under_a_free_name() {
        let dir = TestDir::new("output-set");
        let taken = dir.file("doc-02.png", b"mine");
        let names = |stem: &str| ["01", "02"].map(|n| dir.path().join(format!("{stem}-{n}.png"))).to_vec();

        let failed = save_set("doc", names, |i| if i == 0 { Ok(vec![0]) } else { Err("bad page".into()) });
        assert_eq!(failed.unwrap_err(), "bad page");
        assert_eq!(dir.names(), ["doc-02.png"]);

        let saved = save_set("doc", names, |i| Ok(vec![i as u8])).unwrap();
        assert_eq!(dir.names(), ["doc-02.png", "doc-2-01.png", "doc-2-02.png"]);
        assert_eq!(std::fs::read(&saved[1]).unwrap(), [1]);
        assert_eq!(std::fs::read(&taken).unwrap(), b"mine");
    }

    #[test]
    fn a_failure_leaves_nothing_behind() {
        let dir = TestDir::new("output-failed");
        let src = dir.file("clip.mp4", b"source");
        assert!(fill(&src, &dir.path().join("clip-speed.mp4"), false).is_err());
        let missing = dir.path().join("gone.mp4");
        assert!(fill(&missing, &missing, true).unwrap_err().contains("not found"));
        assert_eq!(dir.names(), ["clip.mp4"]);
    }
}
