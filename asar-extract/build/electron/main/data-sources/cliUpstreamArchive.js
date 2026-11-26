"use strict";
/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require('node:fs');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { createGunzip } = require('node:zlib');
const tar = require('tar-stream');
const yauzl = require('yauzl');
function safeEntry(name) {
    return (typeof name === 'string' &&
        name.length <= 4096 &&
        !name.startsWith('/') &&
        !name.includes('\\') &&
        !name.includes('\0') &&
        !name.includes(':') &&
        !name.split('/').includes('..'));
}
/** Read selected regular files (all when selected=null); never extract upstream paths directly. */
async function readCliUpstreamArchive(file, source, selected, accept, signal) {
    const allFiles = selected === null;
    const remaining = new Set(selected ?? []);
    let entries = 0;
    let unpacked = 0;
    const seen = new Set();
    const check = (name, size) => {
        signal?.throwIfAborted();
        entries++;
        unpacked += size;
        if (!safeEntry(name) ||
            seen.has(name) ||
            !Number.isSafeInteger(size) ||
            size < 0 ||
            size > source.maxFileBytes ||
            entries > source.entryCount ||
            unpacked > source.unpackedBytes)
            throw new Error('CLI_RESOURCE_UNSAFE_UPSTREAM_ARCHIVE');
        seen.add(name);
    };
    const consume = async (name, stream, size, mode, regular = true) => {
        const chunks = [];
        let bytes = 0;
        for await (const chunk of stream) {
            signal?.throwIfAborted();
            bytes += chunk.length;
            if (bytes > size)
                throw new Error('CLI_RESOURCE_UPSTREAM_SIZE_MISMATCH');
            if ((allFiles && regular) || remaining.has(name))
                chunks.push(chunk);
        }
        if (bytes !== size)
            throw new Error('CLI_RESOURCE_UPSTREAM_SIZE_MISMATCH');
        if ((allFiles && regular) || remaining.delete(name))
            await accept(name, Buffer.concat(chunks), mode);
    };
    if (source.format === 'tar.gz') {
        const extract = tar.extract();
        extract.on('entry', (header, stream, next) => {
            try {
                check(header.name, header.size);
                if (remaining.has(header.name) && header.type !== 'file')
                    throw new Error('CLI_RESOURCE_UPSTREAM_NOT_FILE');
                void consume(header.name, stream, header.size, header.mode, header.type === 'file').then(() => next(), error => extract.destroy(error));
            }
            catch (error) {
                extract.destroy(error);
            }
        });
        let expanded = 0;
        const bounded = new Transform({
            transform(chunk, _encoding, callback) {
                expanded += chunk.length;
                callback(expanded > source.unpackedBytes + source.entryCount * 4096 + 1024 * 1024
                    ? new Error('CLI_RESOURCE_UPSTREAM_SIZE_MISMATCH')
                    : null, chunk);
            },
        });
        await pipeline(fs.createReadStream(file), createGunzip(), bounded, extract, { signal });
    }
    else if (source.format === 'zip') {
        await new Promise((resolve, reject) => {
            yauzl.open(file, { lazyEntries: true, validateEntrySizes: true }, (error, zip) => {
                if (error) {
                    reject(error);
                    return;
                }
                const abort = () => fail(new Error('CLI_RESOURCE_CANCELLED'));
                const fail = error => {
                    signal?.removeEventListener('abort', abort);
                    zip.close();
                    reject(error);
                };
                signal?.addEventListener('abort', abort, { once: true });
                zip.on('error', fail);
                zip.on('end', () => {
                    signal?.removeEventListener('abort', abort);
                    resolve();
                });
                zip.on('entry', entry => {
                    try {
                        check(entry.fileName, entry.uncompressedSize);
                        const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
                        if ((!allFiles && !remaining.has(entry.fileName)) ||
                            (allFiles && (entry.fileName.endsWith('/') || (mode && mode !== 0x8000)))) {
                            zip.readEntry();
                            return;
                        }
                        if (entry.fileName.endsWith('/') || (mode && mode !== 0x8000))
                            throw new Error('CLI_RESOURCE_UPSTREAM_NOT_FILE');
                        zip.openReadStream(entry, (error, stream) => {
                            if (error) {
                                fail(error);
                                return;
                            }
                            void consume(entry.fileName, stream, entry.uncompressedSize, (entry.externalFileAttributes >>> 16) & 0o777).then(() => zip.readEntry(), fail);
                        });
                    }
                    catch (error) {
                        fail(error);
                    }
                });
                if (signal?.aborted)
                    abort();
                else
                    zip.readEntry();
            });
        });
    }
    else
        throw new Error('CLI_RESOURCE_UPSTREAM_FORMAT');
    if (remaining.size)
        throw new Error('CLI_RESOURCE_UPSTREAM_FILES_MISSING');
}
module.exports = { readCliUpstreamArchive };
//# sourceMappingURL=cliUpstreamArchive.js.map