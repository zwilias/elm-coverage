var fs = require("fs/promises"),
    path = require("path"),
    Readable = require("stream").Readable,
    pipeline = require("stream/promises").pipeline,
    zlib = require("zlib"),
    tar = require("tar");

var binVersion = "0.0.7";
var root =
    "https://github.com/zwilias/elm-instrument/releases/download/" +
    binVersion +
    "/";

var urls = {
    "darwin-arm64": root + "osx-x64.tar.gz",
    "darwin-x64": root + "osx-x64.tar.gz",
    "linux-x64": root + "linux-x64.tar.gz",
    "win32-x64": root + "windows-x64.tar.gz",
    "win32-ia32": root + "windows-ia32.tar.gz"
};

async function install(platform, arch) {
    platform = platform || process.platform;
    arch = arch || process.arch;

    var buildId = platform + "-" + arch;
    var url = urls[buildId];
    if (!url) {
        // An external native binary keeps unsupported release platforms usable.
        console.log(
            "No prebuilt elm-instrument is available for " +
                buildId +
                ". Install elm-instrument separately and put it on PATH, or set ELM_INSTRUMENT to its path."
        );
        return;
    }

    var destination = path.join(__dirname, "unpacked_bin");
    await fs.mkdir(destination, { recursive: true });

    var response = await fetch(url, { redirect: "follow" });
    if (!response.ok || !response.body) {
        throw new Error("Unable to download " + url + ": HTTP " + response.status);
    }

    await pipeline(
        Readable.fromWeb(response.body),
        zlib.createGunzip(),
        tar.x({ cwd: destination })
    );

    var extension = platform === "win32" ? ".exe" : "";
    var binary = path.join(destination, "elm-instrument" + extension);
    await fs.access(binary);
    await fs.chmod(binary, 0o755);
    console.log("Successfully downloaded and processed " + url);
}

module.exports = { install: install, urls: urls };

if (require.main === module) {
    install().catch(function(error) {
        console.error(error);
        process.exitCode = 1;
    });
}
