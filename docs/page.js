// seedtool.wasm is the unmodified seedtool command-line program, compiled for
// WASI (the WebAssembly System Interface). This page runs it once for every
// output format, the same way one would run it in a terminal, and shows what
// it prints.

const OUTPUT_FORMATS = {
    "hex": ["--out", "hex"],
    "btw": ["--out", "btw"],
    "bip39": ["--out", "bip39"],
    "sskr": ["--out", "sskr", "--sskr-format", "btw"],
};

// Additional runs whose output is shown as QR codes.
const QR_FORMATS = {
    "envelope": ["--out", "envelope"],
    "sskr": ["--out", "sskr", "--sskr-format", "ur"],
};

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
function parseArguments(input) {
    const allWords = splitArguments(input);
    const words = allWords.map(word => word.text);
    const options = [];
    const inputLines = [];
    let hasGroups = false;
    let continueLine = false;

    const addInput = i => {
        if (allWords[i].quoted || !continueLine) {
            inputLines.push(words[i]);
        } else {
            inputLines[inputLines.length - 1] += " " + words[i];
        }
        continueLine = !allWords[i].quoted;
    };

    const isGroup = word => /^\d+-of-\d+$/.test(word);
    const isFlag = word => ["-h", "--help", "-V", "--version"].includes(word);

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
        } else if (isFlag(word) || /^--[^=]+=/.test(word) || /^-[^-]./.test(word)) {
            // An option without a value, or with the value attached.
            options.push(word);
        } else if (/^-/.test(word)) {
            // An option followed by its value.
            options.push(word);
            if (i + 1 < words.length) options.push(words[++i]);
        } else {
            addInput(i);
        }
    }

    return {options, input: inputLines.length ? inputLines.join("\n") : null, hasGroups};
}

function seedtoolArguments(entropy, parsed, formatArguments) {
    const args = [`--deterministic=${entropy}`, ...parsed.options];
    // seedtool has no default for how to split a seed into shares.
    if (formatArguments.includes("sskr") && !parsed.hasGroups) args.push(...DEFAULT_SSKR_GROUP);
    args.push(...formatArguments);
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

    let parsed;
    try {
        parsed = parseArguments(document.getElementById("input").value);
    } catch (error) {
        for (const format of Object.keys(OUTPUT_FORMATS)) {
            showOutput(document.getElementById(`output-${format}`), error.message, true);
        }
        return;
    }

    let randomBytes;
    const run = async formatArguments => {
        randomBytes ??= await deriveRandomBytes(entropy);
        return runSeedtool(seedtoolArguments(entropy, parsed, formatArguments), randomBytes);
    };

    for (const [format, formatArguments] of Object.entries(OUTPUT_FORMATS)) {
        const element = document.getElementById(`output-${format}`);
        try {
            const result = await run(formatArguments);
            showOutput(element, result.stdout + result.stderr, result.exitCode != 0);
        } catch (error) {
            console.error(error);
            showOutput(element, String(error), true);
        }
    }

    for (const formatArguments of Object.values(QR_FORMATS)) {
        try {
            const result = await run(formatArguments);
            if (result.exitCode != 0) continue;
            for (const line of splitLines(result.stdout)) {
                if (/^ur:/.test(line)) displayAsQrCode(line);
            }
        } catch (error) {
            console.error(error);
        }
    }

    initQrCarousel();
}

// Runs of seedtool are queued, so that their outputs don't get mixed up.
let lastRun = Promise.resolve();
function queueGenerate() {
    lastRun = lastRun.then(generate);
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
    document.getElementById('lets-go').addEventListener('click', queueGenerate);
    for (const id of ['entropy', 'input']) {
        document.getElementById(id).addEventListener('keydown', event => {
            if (event.key == 'Enter') queueGenerate();
        });
    }
    queueGenerate();
});
