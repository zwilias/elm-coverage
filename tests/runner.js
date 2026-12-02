var spawn = require("cross-spawn"),
    chai = require("chai"),
    Promise = require("bluebird"),
    assert = chai.assert,
    expect = chai.expect,
    shell = require("shelljs"),
    path = require("path"),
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
        var instrument = process.env.ELM_INSTRUMENT_TEST_BIN;
        if (!instrument) {
            // No portable native instrument is committed; require a real external fixture.
            return this.skip();
        }

        // npm adds node_modules/.bin to PATH, hiding accidental global runner resolution.
        var env = Object.assign({}, process.env, {
            ELM_INSTRUMENT: instrument,
            PATH: [
                path.dirname(process.execPath),
                "/usr/local/sbin",
                "/usr/local/bin",
                "/usr/sbin",
                "/usr/bin",
                "/sbin",
                "/bin"
            ].join(path.delimiter)
        });
        var result = await runCoverage(env);
        assert.equal(result.exitCode, 0, "Expected direct coverage run to succeed:\n" + result.stderr);

        var json = await generateJSON(env);
        assertPositiveFooCoverage(json, "Main");
        assertPositiveFooCoverage(json, "Simple");
    });
});

function runCoverage(env) {
    return new Promise((resolve, reject) => {
        var child = spawn.spawn(elmCoverage, {
            cwd: path.join("tests", "data", "simple"),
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

function generateJSON(env) {
    return new Promise((resolve, reject) => {
        var process = spawn.spawn(
            elmCoverage,
            ["generate", "--report", "json"],
            {
                cwd: path.join("tests", "data", "simple"),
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
