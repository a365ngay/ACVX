"""Sign trusted desktop workflow artifacts locally and prepare a GitHub draft."""
import argparse
import hashlib
import http.client
import json
import plistlib
import shutil
import stat
import subprocess
import tarfile
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
VERSION = json.loads((HERE.parent / "src-tauri/tauri.conf.json").read_text("utf8"))["version"]


def package(app, modes, out):
    ticket = app / "Contents/CodeResources"
    if not ticket.is_file() or not ticket.stat().st_size:
        raise ValueError("Missing notarization ticket")
    files = {p.relative_to(app.parent).as_posix(): p for p in app.rglob("*") if p.is_file()}
    if modes.keys() - files.keys():
        raise ValueError("Incomplete signed bundle")
    for name in ("MacOS/acvx", "Resources/runtime/node", "Resources/runtime/src/desktop/acm-desktop", "Resources/runtime/bin/acm-lazy"):
        if not modes[f"ACVX.app/Contents/{name}"] & 0o111:
            raise ValueError(f"Missing execute permission for {name}")
    with zipfile.ZipFile(out / f"ACVX_{VERSION}_aarch64.zip", "x") as manual, \
            tarfile.open(out / "ACVX.app.tar.gz", "x:gz") as updater:
        for name, path in files.items():
            mode = modes.get(name, 0o644)
            item = zipfile.ZipInfo(name)
            item.create_system = 3
            item.external_attr = (stat.S_IFREG | mode) << 16
            manual.writestr(item, path.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
            entry = updater.gettarinfo(str(path), arcname=name)
            entry.mode = mode
            with path.open("rb") as stream:
                updater.addfile(entry, stream)


def prepare_mac(archive, out):
    work = out / "apple-work"
    work.mkdir()
    with tarfile.open(archive) as source:
        for member in source:
            if not (member.isfile() or member.isdir()) or member.name.split("/")[0] != "ACVX.app":
                raise ValueError(f"Unexpected archive member {member.name}")
        modes = {m.name: m.mode & 0o777 for m in source if m.isfile()}
        source.extractall(work, filter="data")
    app = work / "ACVX.app"
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if info["CFBundleIdentifier"] != "app.acvx.desktop" or info["CFBundleShortVersionString"] != VERSION:
        raise ValueError("Unexpected ACVX version or identifier")
    for action in ("Sign", "Notarize"):
        subprocess.run(["powershell.exe", "-NoProfile", "-File", HERE / "sign-local.ps1", action, app], check=True)
    package(app, modes, out)
    shutil.rmtree(work)  # packaged: the unpacked app is not needed (kept when a step fails, to look at)


def release_key(path):
    try:
        return tuple(int(n) for n in path.name.removeprefix("release-").split("."))
    except ValueError:
        return None


def prune_releases(keep):
    """Remove the release folders of older versions, keeping this one and the newest before it."""
    older = sorted((p for p in keep.parent.glob("release-*") if p.is_dir() and p != keep
                    and release_key(p) is not None and release_key(p) < release_key(keep)), key=release_key)
    for old in older[:-1]:
        shutil.rmtree(old)
        print("Removed", old)


def upload_draft(out, assets):
    tag = f"v{VERSION}"
    remote = subprocess.check_output(["git", "ls-remote", "https://github.com/a365ngay/ACVX.git",
                                      f"refs/tags/{tag}", f"refs/tags/{tag}^{{}}"], text=True)
    head = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    if not remote or remote.splitlines()[-1].split()[0] != head:
        raise ValueError(f"Expected remote tag {tag} at HEAD")
    credential = subprocess.check_output(["git", "credential", "fill"], text=True,
                                         input="protocol=https\nhost=github.com\npath=a365ngay/ACVX.git\n\n")
    token = next(s[9:] for s in credential.splitlines() if s.startswith("password="))

    def post(host, path, body, mime):
        conn = http.client.HTTPSConnection(host, timeout=300)
        try:
            conn.request("POST", "/repos/a365ngay/ACVX/releases" + path, body,
                         {"Authorization": f"Bearer {token}", "Content-Type": mime, "User-Agent": "ACVX-release"})
            response = conn.getresponse()
            if response.status != 201:
                raise RuntimeError(f"GitHub HTTP {response.status} for {path or tag}")
            return json.load(response)
        finally:
            conn.close()

    notes = (out / "notes.txt").read_text("utf8")
    draft = post("api.github.com", "", json.dumps(dict(tag_name=tag, name=f"ACVX {VERSION}",
                 body=notes, draft=True)).encode(), "application/json")
    print("Draft:", draft["html_url"])
    for asset in assets:
        data = asset.read_bytes()
        result = post("uploads.github.com", f"/{draft['id']}/assets?name={asset.name}", data,
                      "application/json" if asset.suffix == ".json" else "application/octet-stream")
        if result["digest"] != "sha256:" + hashlib.sha256(data).hexdigest():
            raise ValueError(f"GitHub digest mismatch for {asset.name}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("artifacts", type=Path, help="Extracted trusted desktop workflow artifacts and notes.txt")
    parser.add_argument("--draft", action="store_true", help="Upload to a new GitHub draft using Git credentials")
    parser.add_argument("--key", type=Path, default=Path.home() / ".tauri/acvx/updater.key")
    args = parser.parse_args()
    root = args.artifacts.resolve()
    names = [f"ACVX_{VERSION}_{suffix}" for suffix in ("x64-setup.exe", "amd64.deb", "amd64.AppImage")]
    inputs = {}
    for name in [*names, "ACVX.app.tar.gz", "notes.txt"]:
        matches = list(root.rglob(name))
        if len(matches) != 1 or not matches[0].is_file():
            raise ValueError(f"Expected one {name} in {root}")
        inputs[name] = matches[0]
    if not inputs["notes.txt"].read_text("utf8").strip() or not args.key.is_file():
        raise ValueError("Missing notes or updater key")
    out = HERE.parent / "outputs" / f"release-{VERSION}" / "distribution"
    out.mkdir(parents=True)
    for name in [*names, "notes.txt"]:
        shutil.copyfile(inputs[name], out / name)
    prepare_mac(inputs["ACVX.app.tar.gz"], out)
    assets = [out / f"ACVX_{VERSION}_aarch64.zip"]
    for name in [*names, "ACVX.app.tar.gz"]:
        subprocess.run(["npx.cmd", "--yes", "--package=@tauri-apps/cli@2.13.1", "tauri",
                        "signer", "sign", "-f", args.key, out / name], check=True, stdout=subprocess.DEVNULL)
        assets.extend([out / name, out / (name + ".sig")])
    subprocess.run(["node", HERE / "update-feed.mjs", out], check=True)
    assets.append(out / "latest.json")
    print(f"Verified release files in {out}")
    if args.draft:
        upload_draft(out, assets)
    prune_releases(out.parent)


if __name__ == "__main__":
    main()
