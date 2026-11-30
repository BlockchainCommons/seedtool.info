// seedtool.wasm is the unmodified seedtool command-line program, compiled for
// WASI (the WebAssembly System Interface). This page runs it once for every
// output format, the same way one would run it in a terminal, and shows what
// it prints.

// The output formats that are shown by default, one per row, with the options
// that select them (--out and --sskr-format).
const OUTPUT_FORMATS = {
    "hex": {out: "hex"},
    "btw": {out: "btw"},
    "bip39": {out: "bip39"},
    "sskr": {out: "sskr", sskrFormat: "btw"},
};

// Additional runs whose output is shown as QR codes.
const QR_FORMATS = [
    {out: "envelope"},
    {out: "sskr", sskrFormat: "ur"},
];

const DEFAULT_SSKR_GROUP = ["--groups", "1-of-1"];

const seedtoolModule = fetch("seedtool.wasm?v=0.4.0")
    .then(response => {
        if (!response.ok) throw new Error(`Could not load seedtool.wasm: HTTP ${response.status}`);
        return response.arrayBuffer();
    })
    .then(buffer => WebAssembly.compile(buffer));
// Errors are reported when seedtool is run.
seedtoolModule.catch(() => {});

function getEntropy() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes).map(b => ('0' + b.toString(16)).slice(-2)).join('');
}

// --- Arguments ---

// Splits the contents of the arguments field into words. Quotes group several
// words into one, as in a shell: "a b", 'a b' and --name="a b" are one word
// each.
function splitArguments(input) {
    const word = /(?:"[^"]*"|'[^']*'|[^\s"'])+/g;
    if (input.replace(word, "").trim() != "") {
        throw new Error("The arguments contain a quote without a matching closing quote.");
    }
    const words = [];
    for (const [match] of input.matchAll(word)) {
        words.push({
            text: match.replace(/"([^"]*)"|'([^']*)'/g, (quoted, double, single) => double ?? single),
            quoted: /^("[^"]*"|'[^']*')$/.test(match),
        });
    }
    return words;
}

// Converts input in formats of the previous seedtool (written in C++, and
// used by earlier versions of this page) that seedtool no longer reads, to
// equivalent formats that it does read. The data itself is not changed.
function convertLegacyInput(line) {
    // An SSKR share in Bytewords with the old CBOR tag ("tuna acid epic")
    // contains the same data as a ur:crypto-sskr, which seedtool reads. The UR
    // uses minimal Bytewords: the first and last letter of every word.
    const words = line.trim().toLowerCase().split(/\s+/);
    if (/^tuna acid epic( [a-z]{4})+$/.test(words.join(" "))) {
        return "ur:crypto-sskr/" + words.map(word => word[0] + word[3]).join("");
    }
    // ur:crypto-seed was renamed to ur:seed.
    return line.replace(/(^|\s)ur:crypto-seed\//gi, "$1ur:seed/");
}

// Separates options from the input that seedtool should transform.
//
// seedtool takes its input as one single command-line argument (standard
// input is not used here). That argument can consist of several words, like a
// BIP-39 mnemonic, and of several lines, like a list of SSKR shares in
// Bytewords with one share per line. In a terminal, one would write:
//
//     seedtool --in bip39 "word1 word2 ..."
//     seedtool --in sskr "tuna next ...
//     tuna next ..."
//
// The arguments field has only one line, so the input is assembled from all
// words that don't belong to an option:
// - Words without quotes are joined with spaces. Quotes are thus optional for
//   a mnemonic: --in bip39 word1 word2 ...
// - Every quoted item becomes a line of its own, and the lines are joined
//   with newlines: --in sskr "tuna next ..." "tuna next ..."
//
// Returns the options, and the input as one string (null if there is none).
// Also reports options that affect what the page does: the output format
// (--out), if given, whether there are --sskr-format or --groups options, and
// whether seedtool will print its help or version instead of a seed.
function parseArguments(input) {
    const allWords = splitArguments(input);
    const words = allWords.map(word => word.text);
    const options = [];
    const inputLines = [];
    let hasGroups = false;
    let hasSskrFormat = false;
    let outputFormat = null;
    let info = null;
    let continueLine = false;

    const noteOption = (name, value) => {
        if (name == "-o" || name == "--out") outputFormat = value;
        if (name == "-s" || name == "--sskr-format") hasSskrFormat = true;
    };

    const addInput = i => {
        if (allWords[i].quoted || !continueLine) {
            inputLines.push(words[i]);
        } else {
            inputLines[inputLines.length - 1] += " " + words[i];
        }
        continueLine = !allWords[i].quoted;
    };

    const isGroup = word => /^\d+-of-\d+$/.test(word);
    const FLAGS = {"-h": "help", "--help": "help", "-V": "version", "--version": "version"};

    for (let i = 0; i < words.length; ++i) {
        const word = words[i];
        if (word == "--") {
            for (let j = i + 1; j < words.length; ++j) addInput(j);
            break;
        } else if (/^(-g|--groups)(=|$)/.test(word)) {
            // Takes one or more group specifications.
            hasGroups = true;
            options.push(word);
            while (i + 1 < words.length && isGroup(words[i + 1])) options.push(words[++i]);
        } else if (word in FLAGS) {
            // An option without a value.
            options.push(word);
            info ??= FLAGS[word];
        } else if (/^--[^=]+=/.test(word)) {
            // --option=value
            options.push(word);
            const split = word.indexOf("=");
            noteOption(word.slice(0, split), word.slice(split + 1));
        } else if (/^-[^-]./.test(word)) {
            // -ovalue or -o=value
            options.push(word);
            noteOption(word.slice(0, 2), word.slice(2).replace(/^=/, ""));
        } else if (/^-/.test(word)) {
            // An option followed by its value.
            options.push(word);
            const value = i + 1 < words.length ? words[++i] : null;
            if (value !== null) options.push(value);
            noteOption(word, value ?? "");
        } else {
            addInput(i);
        }
    }

    const joinedInput = inputLines.length ? inputLines.map(convertLegacyInput).join("\n") : null;
    return {options, input: joinedInput, hasGroups, hasSskrFormat, outputFormat, info};
}

// Assembles the arguments for one run of seedtool. The format is one of
// OUTPUT_FORMATS or QR_FORMATS. Options that the user specified take
// precedence over those of the format, since seedtool accepts each only once.
function seedtoolArguments(entropy, parsed, format) {
    const args = [`--deterministic=${entropy}`, ...parsed.options];
    const out = parsed.outputFormat ?? format.out;
    // seedtool has no default for how to split a seed into shares.
    if (out == "sskr" && !parsed.hasGroups) args.push(...DEFAULT_SSKR_GROUP);
    if (parsed.outputFormat === null && format.out) args.push("--out", format.out);
    if (format.sskrFormat && !parsed.hasSskrFormat) args.push("--sskr-format", format.sskrFormat);
    // The input is a single argument, even if it has several lines. The "--"
    // makes seedtool treat it as input even if it starts with a dash.
    if (parsed.input !== null) args.push("--", parsed.input);
    return args;
}

// --- Running seedtool ---

// Derives the random bytes that seedtool gets from the "operating system".
//
// seedtool generates the seed itself from --deterministic, but it draws the
// randomness for splitting a seed into SSKR shares from the system. Deriving
// that from the entropy as well means that the page's output depends on
// nothing but the entropy field, and that every run of seedtool produces the
// same shares -- so that shares shown as text and as QR codes can be combined.
async function deriveRandomBytes(entropy) {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
        "raw", encoder.encode("seedtool.info random_get\0" + entropy), "HKDF", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits(
        {name: "HKDF", hash: "SHA-256", salt: new Uint8Array(32), info: encoder.encode("random_get")},
        key, 8 * 4096);
    return new Uint8Array(bits);
}

class SeedtoolExit {
    constructor(code) { this.code = code; }
}

// Runs seedtool with the given arguments, as a fresh process.
// Returns {exitCode, stdout, stderr}.
async function runSeedtool(args, randomBytes) {
    const module = await seedtoolModule;

    // Error codes of WASI.
    const SUCCESS = 0, BADF = 8, NOSYS = 52;
    const encoder = new TextEncoder();
    const argv = ["seedtool", ...args].map(arg => encoder.encode(arg + "\0"));
    const environment = ["NO_COLOR=1"].map(variable => encoder.encode(variable + "\0"));
    const output = {1: [], 2: []};
    let randomOffset = 0;
    let instance;

    // These must be created anew for every use, because the memory can grow.
    const view = () => new DataView(instance.exports.memory.buffer);
    const bytes = () => new Uint8Array(instance.exports.memory.buffer);

    const stringSizes = (strings, countPointer, sizePointer) => {
        view().setUint32(countPointer, strings.length, true);
        view().setUint32(sizePointer, strings.reduce((size, s) => size + s.length, 0), true);
        return SUCCESS;
    };
    const writeStrings = (strings, pointersPointer, bufferPointer) => {
        for (const string of strings) {
            view().setUint32(pointersPointer, bufferPointer, true);
            bytes().set(string, bufferPointer);
            pointersPointer += 4;
            bufferPointer += string.length;
        }
        return SUCCESS;
    };

    const wasi = {
        args_sizes_get: (countPointer, sizePointer) => stringSizes(argv, countPointer, sizePointer),
        args_get: (pointersPointer, bufferPointer) => writeStrings(argv, pointersPointer, bufferPointer),
        environ_sizes_get: (countPointer, sizePointer) => stringSizes(environment, countPointer, sizePointer),
        environ_get: (pointersPointer, bufferPointer) => writeStrings(environment, pointersPointer, bufferPointer),

        clock_time_get(clockId, precision, timePointer) {
            view().setBigUint64(timePointer, BigInt(Date.now()) * 1000000n, true);
            return SUCCESS;
        },

        random_get(pointer, length) {
            if (randomOffset + length > randomBytes.length) {
                throw new Error("seedtool requested more random bytes than expected.");
            }
            bytes().set(randomBytes.subarray(randomOffset, randomOffset + length), pointer);
            randomOffset += length;
            return SUCCESS;
        },

        fd_write(fd, iovsPointer, iovsLength, writtenPointer) {
            if (!(fd in output)) return BADF;
            let written = 0;
            for (let i = 0; i < iovsLength; ++i) {
                const pointer = view().getUint32(iovsPointer + 8 * i, true);
                const length = view().getUint32(iovsPointer + 8 * i + 4, true);
                output[fd].push(bytes().slice(pointer, pointer + length));
                written += length;
            }
            view().setUint32(writtenPointer, written, true);
            return SUCCESS;
        },

        fd_read(fd, iovsPointer, iovsLength, readPointer) {
            // Standard input is empty.
            if (fd != 0) return BADF;
            view().setUint32(readPointer, 0, true);
            return SUCCESS;
        },

        fd_fdstat_get(fd, statPointer) {
            if (fd > 2) return BADF;
            bytes().fill(0, statPointer, statPointer + 24);
            view().setUint8(statPointer, 4);  // A regular file, not a terminal.
            return SUCCESS;
        },

        fd_close: fd => fd > 2 ? BADF : SUCCESS,
        // There is no file system.
        fd_prestat_get: () => BADF,

        proc_exit(code) {
            throw new SeedtoolExit(code);
        },
    };
    // Anything else (in practice: file system access) is not supported.
    for (const {module: moduleName, name} of WebAssembly.Module.imports(module)) {
        if (moduleName == "wasi_snapshot_preview1" && !(name in wasi)) wasi[name] = () => NOSYS;
    }

    instance = await WebAssembly.instantiate(module, {wasi_snapshot_preview1: wasi});

    let exitCode = 0;
    let crash = "";
    try {
        instance.exports._start();
    } catch (error) {
        if (error instanceof SeedtoolExit) {
            exitCode = error.code;
        } else {
            // seedtool crashed. It usually prints the reason before that.
            exitCode = 1;
            crash = `seedtool crashed: ${error}\n`;
        }
    }

    const decode = chunks => new TextDecoder().decode(new Uint8Array(chunks.flatMap(chunk => Array.from(chunk))));
    return {exitCode, stdout: decode(output[1]), stderr: decode(output[2]) + crash};
}

// --- Display ---

function setBackgroundColor(element, color) {
    for (const c of Array.from(element.classList)) {
        if (/^bg-/.test(c)) element.classList.remove(c);
    }
    element.classList.add(color);
}

function splitLines(text) {
    const lines = text.split("\n");
    if (lines[lines.length - 1] == "") lines.pop();
    return lines;
}

function showOutput(element, text, isError) {
    element.textContent = "";
    for (const line of splitLines(text)) {
        const span = document.createElement("span");
        span.textContent = line;
        element.appendChild(span);
        element.appendChild(document.createElement("br"));
    }
    setBackgroundColor(element.parentElement, isError ? "bg-red-200/50" : "bg-blue-200/50");
}

async function generate() {
    const entropy = document.getElementById("entropy").value;
    const qrOutput = document.getElementById("output-qr");
    qrOutput.textContent = "";

    // With an --out option, there is a single row for that format instead of
    // the default ones. The same goes for --help and --version.
    const showRows = custom => {
        for (const row of document.querySelectorAll(".default-output")) row.hidden = custom;
        document.getElementById("custom-output").hidden = !custom;
        // Hidden rows don't keep earlier output.
        const hidden = custom ? Object.keys(OUTPUT_FORMATS) : ["custom"];
        for (const name of hidden) document.getElementById(`output-${name}`).textContent = "";
    };

    let parsed;
    try {
        parsed = parseArguments(document.getElementById("input").value);
    } catch (error) {
        showRows(false);
        for (const format of Object.keys(OUTPUT_FORMATS)) {
            showOutput(document.getElementById(`output-${format}`), error.message, true);
        }
        return;
    }

    let randomBytes;
    // Runs seedtool and shows what it prints, in the element if there is one,
    // and as QR codes if requested.
    const run = async (format, element, showQrCodes) => {
        try {
            randomBytes ??= await deriveRandomBytes(entropy);
            const result = await runSeedtool(seedtoolArguments(entropy, parsed, format), randomBytes);
            if (element) showOutput(element, result.stdout + result.stderr, result.exitCode != 0);
            if (!showQrCodes || result.exitCode != 0) return;
            for (const line of splitLines(result.stdout)) {
                if (/^ur:/.test(line)) displayAsQrCode(line);
            }
        } catch (error) {
            console.error(error);
            if (element) showOutput(element, String(error), true);
        }
    };

    if (parsed.info !== null || parsed.outputFormat !== null) {
        showRows(true);
        document.getElementById("label-custom").textContent = parsed.info ?? parsed.outputFormat;
        const element = document.getElementById("output-custom");
        // The help text is indented.
        element.parentElement.classList.toggle("whitespace-pre-wrap", parsed.info !== null);
        element.parentElement.classList.toggle("whitespace-normal", parsed.info === null);
        await run({}, element, parsed.info === null);
    } else {
        showRows(false);
        for (const [name, format] of Object.entries(OUTPUT_FORMATS)) {
            await run(format, document.getElementById(`output-${name}`), false);
        }
        for (const format of QR_FORMATS) {
            await run(format, null, true);
        }
    }

    initQrCarousel();
}

// Runs of seedtool are queued, so that their outputs don't get mixed up.
let lastRun = Promise.resolve();
function queueGenerate() {
    lastRun = lastRun.then(generate);
}

// Puts the arguments of an example into the arguments field, and runs seedtool.
function useExample(exampleArguments) {
    const input = document.getElementById("input");
    const current = input.value.trim();
    // Arguments that the user typed are not replaced without asking.
    const examples = Array.from(document.querySelectorAll(".example"), example => example.dataset.arguments);
    if (current != "" && !examples.includes(current)
        && !confirm("Replace the current arguments with this example?")) return;
    input.value = exampleArguments;
    queueGenerate();
}

function displayAsQrCode(text) {
    const qrContainer = document.createElement("div");
    qrContainer.classList.add("qr-container", "hidden", "flex-1", "w-10/12", "px-2", "text-center");
    const qrDiv = document.createElement("div");
    qrDiv.classList.add("qr");
    qrContainer.appendChild(qrDiv);
    const qrText = document.createElement("code");
    qrText.classList.add("qr-text");
    qrText.textContent = text;
    qrContainer.appendChild(qrText);
    document.getElementById("output-qr").appendChild(qrContainer);

    new QRCode(qrDiv, text.toUpperCase());
}

function initQrCarousel() {
    const output = document.getElementById("output-qr");
    if (!output.firstChild) return;

    const prevButton = document.createElement("button");
    prevButton.classList.add("flex-none", "w-1/12", "bg-blue-500", "hover:bg-blue-700", "text-white", "font-bold", "py-2", "px-2", "rounded", "opacity-50", "cursor-not-allowed");
    prevButton.textContent = "<";
    output.prepend(prevButton);
    const nextButton = document.createElement("button");
    nextButton.classList.add("flex-none", "w-1/12", "bg-blue-500", "hover:bg-blue-700", "text-white", "font-bold", "py-2", "px-2", "rounded", "opacity-50", "cursor-not-allowed");
    nextButton.textContent = ">";
    output.append(nextButton);

    prevButton.addEventListener('click', () => {
        const active = output.getElementsByClassName("qr-container active")[0];
        const prev = active.previousElementSibling;
        if (prev.classList.contains("qr-container")) {
            active.classList.replace("active", "hidden");
            prev.classList.replace("hidden", "active");
            nextButton.classList.remove("opacity-50", "cursor-not-allowed");

            const newPrev = prev.previousElementSibling;
            if (!newPrev.classList.contains("qr-container")) {
                prevButton.classList.add("opacity-50", "cursor-not-allowed");
            }
        }
    });

    nextButton.addEventListener('click', () => {
        const active = output.getElementsByClassName("qr-container active")[0];
        const next = active.nextElementSibling;
        if (next.classList.contains("qr-container")) {
            active.classList.replace("active", "hidden");
            next.classList.replace("hidden", "active");
            prevButton.classList.remove("opacity-50", "cursor-not-allowed");

            const newNext = next.nextElementSibling;
            if (!newNext.classList.contains("qr-container")) {
                nextButton.classList.add("opacity-50", "cursor-not-allowed");
            }
        }
    });

    const active = output.getElementsByClassName("qr-container")[0]
    const next = active.nextElementSibling;
    active.classList.replace("hidden", "active");
    if (next.classList.contains("qr-container")) {
        nextButton.classList.remove("opacity-50", "cursor-not-allowed");
    }
}

window.addEventListener('load', () => {
    document.getElementById('entropy').value = getEntropy();

    // Prints "seedtool-cli 1.2.3". This needs no real random numbers.
    runSeedtool(["--version"], new Uint8Array(4096)).then(result => {
        const version = result.stdout.trim().split(" ").pop();
        if (result.exitCode == 0) document.getElementById("seedtool-version").textContent = `v${version}`;
    }).catch(error => console.error(error));
    document.getElementById('lets-go').addEventListener('click', queueGenerate);
    for (const example of document.querySelectorAll('.example')) {
        example.addEventListener('click', () => useExample(example.dataset.arguments));
    }
    for (const id of ['entropy', 'input']) {
        document.getElementById(id).addEventListener('keydown', event => {
            if (event.key == 'Enter') queueGenerate();
        });
    }
    queueGenerate();
});
