var urls = require("../install").urls;

async function checkBinaries() {
    var failed = false;

    for (var entry of Object.entries(urls)) {
        var buildId = entry[0];
        var url = entry[1];

        try {
            var response = await fetch(url, { redirect: "follow" });
            if (!response.ok) {
                throw new Error("HTTP " + response.status);
            }
            await response.arrayBuffer();
            console.log("OKAY: [" + buildId + "] " + url);
        } catch (error) {
            failed = true;
            console.error("ERROR: [" + buildId + "] " + url + ": " + error.message);
        }
    }

    if (failed) {
        process.exitCode = 1;
    }
}

checkBinaries();
