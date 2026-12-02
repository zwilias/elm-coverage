var spawn = require("cross-spawn"),
    chai = require("chai"),
    Promise = require("bluebird"),
    assert = chai.assert,
    expect = chai.expect,
    shell = require("shelljs"),
    path = require("path"),
    os = require("os"),
    fs = require("fs-extra"),
    chaiMatchPattern = require("chai-match-pattern");

chai.use(require("chai-json-schema-ajv"));
chai.use(chaiMatchPattern);
var _ = chaiMatchPattern.getLodashModule();
_.mixin({
    matchesPath: (expected, actual) => actual.replace("\\", "/") === expected
});

var elmCoverage = require.resolve( path.join("..", "bin", "elm-coverage"));

describe("Sanity test", () => {
    it("prints the usage instructions when running with `--help`", done => {
        var process = spawn.spawn(elmCoverage, ["--help"]);
        var output = "";

        process.stderr.on("data", data => {
            console.error(data.toString());
        });
        process.stdout.on("data", data => {
            output += data;
        });

        process.on("exit", exitCode => {
            assert.equal(exitCode, 0, "Expected to exit with 0 exitcode");
            assert.notEqual(output, "", "Expected to have some output");
            done();
        });
    });
});

describe("E2E tests", function() {
    this.timeout(Infinity);
    it("Should run succesfully", done => {
        var process = spawn.spawn(elmCoverage, {
            cwd: path.join("tests", "data", "simple")
        });

        process.stderr.on("data", data => {
            console.error(data.toString());
        });

        process.on("exit", exitCode => {
            assert.equal(exitCode, 0, "Expected to finish succesfully");
            done();
        });
    });

    it("Should generate schema-validated JSON", () =>
        Promise.all([
            fs.readJSON(require.resolve("../docs/elm-coverage.json")),
            generateJSON()
        ]).spread((schema, json) => {
            expect(json).to.be.jsonSchema(schema);
        }));

    it("Should generate JSON that matches the pregenerated one, modulus runcount", () =>
        Promise.all([
            generateJSON(),
            fs.readJSON(require.resolve("./data/simple/expected.json"))
        ]).spread((actual, expectedJSON) => {
            var expected = {};

            //expected event is "coverage"
            expected.event = "coverage";

            // Ignore runcounts
            expected.coverageData = _.mapValues(
                expectedJSON.coverageData,
                moduleData =>
                    _.map(moduleData, coverage =>
                        Object.assign({}, coverage, {
                            count: _.isInteger
                        })
                    )
            );

            // System agnostic paths
            expected.moduleMap = _.mapValues(
                expectedJSON.moduleMap,
                modulePath => _.partial(_.matchesPath, modulePath, _)
            );

            expect(actual).to.matchPattern(expected);
        }));

    it("uses the bundled elm-test without a PATH runner", async function() {
        var extension = process.platform === "win32" ? ".exe" : "";
        var bundled = path.join(__dirname, "..", "unpacked_bin", "elm-instrument" + extension);
        var instrument = process.env.ELM_INSTRUMENT_TEST_BIN ||
            (fs.existsSync(bundled) ? bundled : null);
        if (!instrument) {
            // Unsupported release platforms can supply a real binary explicitly; never fake one.
            return this.skip();
        }

        var elm = shell.which("elm");
        elm = elm && elm.toString();
        assert.isOk(elm, "Expected an Elm 0.19.1 compiler on the parent PATH");
        var temporary = fs.mkdtempSync(path.join(os.tmpdir(), "elm-coverage-direct-"));
        try {
            var project = path.join(temporary, "project");
            fs.copySync(path.join(__dirname, "data", "simple"), project);
            fs.removeSync(path.join(project, ".coverage"));
            fs.removeSync(path.join(project, "elm-stuff"));

            // Only these shims are on PATH: no global elm-test or npm .bin directory can leak in.
            var toolPath = path.join(temporary, "tools");
            fs.mkdirSync(toolPath);
            createToolShim(toolPath, "node", process.execPath);
            createToolShim(toolPath, "elm", elm);
            var env = Object.assign({}, process.env, {
                ELM_INSTRUMENT: instrument,
                PATH: toolPath
            });

            var result = await runCoverage(env, project);
            assert.equal(result.exitCode, 0, "Expected direct coverage run to succeed:\n" + result.stderr);

            var json = await generateJSON(env, project);
            assertPositiveFooCoverage(json, "Main");
            assertPositiveFooCoverage(json, "Simple");
        } finally {
            fs.removeSync(temporary);
        }
    });
});

function createToolShim(directory, name, executable) {
    if (process.platform === "win32") {
        fs.writeFileSync(path.join(directory, name + ".cmd"), '@"' + executable + '" %*\r\n');
    } else {
        fs.symlinkSync(executable, path.join(directory, name));
    }
}

function runCoverage(env, project) {
    return new Promise((resolve, reject) => {
        var child = spawn.spawn(elmCoverage, {
            cwd: project,
            env: env
        });
        var stderr = "";

        child.stderr.on("data", data => {
            stderr += data;
        });
        child.on("error", reject);
        child.on("exit", exitCode => resolve({ exitCode: exitCode, stderr: stderr }));
    });
}

function assertPositiveFooCoverage(json, moduleName) {
    // Independent oracle: Example.elm evaluates both declarations to produce "hello world".
    // Exact counts vary by runner, but neither declaration can have zero executions.
    var declarations = json.coverageData[moduleName];
    assert.isArray(declarations, "Expected coverage declarations for " + moduleName);
    var foo = declarations.find(declaration =>
        declaration.type === "declaration" && declaration.name === "foo"
    );
    assert.isOk(foo, "Expected coverage for " + moduleName + ".foo");
    assert.isTrue(Number.isInteger(foo.count), "Expected an integer count for " + moduleName + ".foo");
    assert.isAbove(foo.count, 0, "Expected executed coverage for " + moduleName + ".foo");
}

function generateJSON(env, project) {
    return new Promise((resolve, reject) => {
        var process = spawn.spawn(
            elmCoverage,
            ["generate", "--report", "json"],
            {
                cwd: project || path.join("tests", "data", "simple"),
                env: env
            }
        );

        var output = "";

        process.stdout.on("data", data => {
            output += data;
        });

        process.on("exit", exitCode => {
            assert.equal(exitCode, 0, "Expected to finish succesfully");
            if (exitCode === 0) {
                resolve(output);
            } else {
                reject(new Error("Expected to finish successfully"));
            }
        });
    }).then(json => JSON.parse(json));
}
