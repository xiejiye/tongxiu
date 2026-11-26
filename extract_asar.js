const fs = require('fs');
const path = require('path');
const asarPath = process.argv[2];
const outDir = process.argv[3];
const buf = fs.readFileSync(asarPath);
// pickle: offset 12 = actual JSON length, JSON starts at offset 16
const jsonLen = buf.readUInt32LE(12);
const headerStart = 16;
const headerStr = buf.slice(headerStart, headerStart + jsonLen).toString('utf8');
const header = JSON.parse(headerStr);
let count = 0;
// data section starts after header: offset 16 + headerSize(offset4) ... actually data begins at 8 + headerSize? 
// Standard: baseOffset = 8 + pickleSize where pickleSize = buf.readUInt32LE(4) ... 
// We'll compute baseOffset = 16 + jsonLen rounded? Use known: dataStart = 8 + headerSize(offset 4)
const headerSizeField = buf.readUInt32LE(4);
const dataBase = 8 + headerSizeField;
function walk(node, base) {
  if (!node.files) return;
  for (const [name, f] of Object.entries(node.files)) {
    const full = path.join(base, name);
    if (f.files) {
      fs.mkdirSync(full, { recursive: true });
      walk(f, full);
    } else {
      const offset = parseInt(f.offset);
      const size = f.size;
      const dataStart = dataBase + offset;
      fs.mkdirSync(path.dirname(full), { recursive: true });
      const data = buf.slice(dataStart, dataStart + size);
      fs.writeFileSync(full, data);
      count++;
    }
  }
}
walk(header, outDir);
console.log('DONE jsonLen=' + jsonLen + ' dataBase=' + dataBase + ' files=' + count);
