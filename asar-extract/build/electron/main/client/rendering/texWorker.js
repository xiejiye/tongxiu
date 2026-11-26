"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = require("node:fs");
const node_path_1 = __importDefault(require("node:path"));
const node_worker_threads_1 = require("node:worker_threads");
const node_tikzjax_1 = __importDefault(require("node-tikzjax"));
const texRenderer_1 = require("./texRenderer");
/** Only lift consecutive leading package/library declarations, never executable settings. */
function packagePreambleEnd(structure) {
    let offset = 0;
    let end = 0;
    const whitespace = () => {
        while (offset < structure.length && /\s/.test(structure[offset]))
            offset++;
    };
    const argument = (opening) => {
        whitespace();
        if (structure[offset] !== opening)
            return false;
        const closing = [opening === '{' ? '}' : ']'];
        for (offset++; offset < structure.length; offset++) {
            const character = structure[offset];
            if (character === '\\') {
                offset++;
                continue;
            }
            if (character === '{')
                closing.push('}');
            else if (character === '[' && closing[closing.length - 1] === ']')
                closing.push(']');
            else if (character === closing[closing.length - 1])
                closing.pop();
            if (!closing.length) {
                offset++;
                return true;
            }
        }
        return false;
    };
    while (offset < structure.length) {
        whitespace();
        const command = /^\\(usepackage|RequirePackage|usetikzlibrary|usepgfplotslibrary)(?![A-Za-z])/.exec(structure.slice(offset));
        if (!command)
            return end ? offset : 0;
        offset += command[0].length;
        whitespace();
        const packageCommand = command[1] === 'usepackage' || command[1] === 'RequirePackage';
        if (packageCommand && structure[offset] === '[' && !argument('['))
            return end;
        if (!argument('{'))
            return end;
        whitespace();
        if (packageCommand && structure[offset] === '[' && !argument('['))
            return end;
        end = offset;
    }
    return end;
}
/** Quote options may follow coordinate macros or foreach clauses, not just node names. */
function usesQuoteOptions(structure) {
    for (const opening of structure.matchAll(/\[/g)) {
        const closing = [']'];
        for (let offset = opening.index + 1; offset < structure.length && closing.length; offset++) {
            const character = structure[offset];
            if (character === '\\') {
                offset++;
                continue;
            }
            if (character === '"')
                return true;
            if (character === '{')
                closing.push('}');
            else if (character === '[' && closing[closing.length - 1] !== '}')
                closing.push(']');
            else if (character === closing[closing.length - 1])
                closing.pop();
        }
    }
    return false;
}
async function render() {
    const { language, source } = (0, texRenderer_1.validateTexRequest)(node_worker_threads_1.workerData);
    const content = source.trim();
    // Match control-symbol pairs first: only an unescaped % starts a TeX comment.
    // Preserve offsets so structure checks never rewrite the source sent to TeX.
    const structure = content.replace(/\\\\|\\%|%[^\r\n]*/g, token => token.startsWith('%') ? ' '.repeat(token.length) : token);
    // TikZJax already contains the standalone document class in its frozen TeX format.
    const prefixLength = /^\s*\\documentclass(?:\[[^\]]*\])?\{standalone\}\s*/.exec(structure)?.[0].length ?? 0;
    const fragment = content.slice(prefixLength);
    const activeSource = structure.slice(prefixLength);
    if (/\\documentclass\b/.test(activeSource))
        throw new Error('Unsupported document class');
    const chemistry = language === 'chemfig' || /\\(?:chemfig|schemestart)\b/.test(activeSource);
    // Drawing fences are independent; load their bundled dependencies in the preamble.
    const angles = /\\pic\b|\bpic\s*(?:\[|\{|\(|at\s*\()/.test(activeSource);
    const quotes = angles || usesQuoteOptions(activeSource);
    const plots = /\\(?:begin\s*\{(?:axis|semilogxaxis|semilogyaxis|loglogaxis)\}|addplot3?\b|pgfplotsset\b)/.test(activeSource);
    const document = /\\begin\s*\{document\}/.test(activeSource);
    const preambleEnd = document ? 0 : packagePreambleEnd(activeSource);
    const drawing = fragment.slice(preambleEnd);
    const body = language === 'chemfig' &&
        !/\\(?:chemfig|schemestart|begin)\b/.test(activeSource.slice(preambleEnd))
        ? `\\chemfig{${drawing}\n}`
        : drawing;
    const input = document
        ? body
        : (preambleEnd ? fragment.slice(0, preambleEnd) + '\n' : '') +
            `\\begin{document}\n${body}\n\\end{document}`;
    const cjk = new Map([
        ...source.matchAll(/[\p{Script=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\u3000-\u303f\uff01-\uff60]/gu),
    ].map(([character]) => [character.codePointAt(0).toString(16).toUpperCase(), character]));
    // Reserve a full-em glyph in TeX, retaining its baseline, color and transforms.
    // Only the generated SVG glyph is replaced; the user's TeX stays unchanged.
    const cjkPreamble = cjk.size
        ? String.raw `\newif\ifRaccoonCJKText
\tikzset{execute at begin node=\RaccoonCJKTexttrue}
\DeclareRobustCommand{\RaccoonCJK}[1]{%
\leavevmode\ifhmode\penalty0\fi%
\hbox{\vrule width0pt height.88em depth.12em%
\special{dvisvgm:raw <g data-raccoon-cjk="#1" data-series="\csname f@series\endcsname" data-shape="\csname f@shape\endcsname">}%
\hbox to1em{M\hss}%
\special{dvisvgm:raw </g>}}}
` +
            [...cjk.keys()]
                .map(hex => `\\DeclareUnicodeCharacter{${hex}}{\\ifRaccoonCJKText\\RaccoonCJK{${hex}}\\else RaccoonU${hex}\\fi}`)
                .join('\n')
        : '';
    // The bundled pgfplots is 1.16. Adapt only known newer compat declarations for
    // preview; supported settings and unknown-version errors retain their handler.
    // This changes neither the stored/copyable source nor the package's feature set.
    const plotPreamble = plots
        ? String.raw `\pgfkeysgetvalue{/pgfplots/compat/.@cmd}\RaccoonOriginalCompat
\pgfkeys{/pgfplots/compat/.code={%
  \pgfkeysifdefined{/pgfplots/compat/general/#1/.@cmd}{%
    \RaccoonOriginalCompat#1\pgfeov
  }{%
    \edef\RaccoonRequestedCompat{#1}%
    \def\RaccoonCompatSeventeen{1.17}%
    \def\RaccoonCompatEighteen{1.18}%
    \ifx\RaccoonRequestedCompat\RaccoonCompatSeventeen
      \RaccoonOriginalCompat1.16\pgfeov
    \else\ifx\RaccoonRequestedCompat\RaccoonCompatEighteen
      \RaccoonOriginalCompat1.16\pgfeov
    \else
      \RaccoonOriginalCompat#1\pgfeov
    \fi\fi
  }%
}}`
        : '';
    // PGF 3.1.5b checks quote syntax before existing keys; automatic loading must
    // retain those keys. A later explicit library load restores its native parser.
    const quotePreamble = quotes
        ? String.raw `\makeatletter
\let\RaccoonOriginalQuoteParser\tikz@quote@parser
\let\RaccoonOriginalSearchAlsoPrepare\pgfkeys@searchalso@prepare@unknown@handler
\def\pgfkeys@searchalso@prepare@unknown@handler#1{%
  \RaccoonOriginalSearchAlsoPrepare{#1}%
  \pgfkeyslet{\pgfkeyscurrentpath/.@raccoon search also}\pgfkeys@global@temp
}
\long\def\RaccoonQuoteSearchPath#1#2{%
  \edef\pgfkeyscurrentkey{#1/\RaccoonQuotedKey}%
  \pgfkeysifassignable{\pgfkeyscurrentkey}{\pgfkeyssuccesstrue}{\pgfkeyssuccessfalse}%
}
\long\def\RaccoonQuoteSearchExists#1#2{%
  \edef\pgfkeyscurrentkey{\pgfkeysdefaultpath\RaccoonQuotedKey}%
  \pgfkeys@split@path
  \pgfkeysifdefined{/handlers/\pgfkeyscurrentname/.@cmd}{#2}{%
    \pgfkeysifdefined{\pgfkeyscurrentpath/.@raccoon search also}{%
      \pgfkeysgetvalue{\pgfkeyscurrentpath/.@raccoon search also}\RaccoonRecordedSearchHandler
      \pgfkeysgetvalue{\pgfkeyscurrentpath/.unknown/.@cmd}\RaccoonActualSearchHandler
      \ifx\RaccoonRecordedSearchHandler\RaccoonActualSearchHandler
        \let\pgfqkeys\RaccoonQuoteSearchPath
        \long\def\pgfkeysalso##1{}%
        \let\pgfkeyscurrentkeyRAW\RaccoonQuotedKey
        \pgfkeysaddeddefaultpathtrue
        \RaccoonActualSearchHandler\pgfkeysnovalue\pgfeov
        \ifpgfkeyssuccess#1\else#2\fi
      \else#2\fi
    }{#2}%
  }%
}
\long\def\RaccoonQuoteKeyExists#1#2{%
  \pgfkeysifassignable{\pgfkeyscurrentkey}{#1}{%
    \pgfkeys@split@path
    \pgfkeysifdefined{/handlers/\pgfkeyscurrentname/.@cmd}{%
      \edef\pgfkeyscurrentkey{\pgfkeyscurrentpath}%
      \RaccoonQuoteKeyExists{#1}{#2}%
    }{#2}%
  }%
}
\long\def\tikz@quote@parser#1{\RaccoonQuoteKey#1=\pgfkeys@stop{#1}}
\long\def\RaccoonQuoteKey#1=#2\pgfkeys@stop#3{%
  \begingroup
  \let\IeC\@firstofone
  \ifdefined\RaccoonCJKTextfalse\RaccoonCJKTextfalse\fi
  % Key lookup must not execute calculations from a quoted label.
  \let\pgfmathparse\relax
  \let\pgfmathprintnumber\relax
  \let\pgfmathresult\relax
  \pgfkeys@spdef\RaccoonQuotedKey{#1}%
  \pgfutil@in@{$}{#1}%
  \ifpgfutil@in@\else
    \protected@edef\RaccoonQuotedKey{\RaccoonQuotedKey}%
  \fi
  \edef\RaccoonQuotedKey{\expandafter\detokenize\expandafter{\RaccoonQuotedKey}}%
  \edef\pgfkeyscurrentkey{\pgfkeysdefaultpath\RaccoonQuotedKey}%
  \RaccoonQuoteKeyExists{%
    \endgroup\pgfkeys@unpack#3=\pgfkeysnovalue=\pgfkeys@stop
  }{%
    \RaccoonQuoteSearchExists{%
      \endgroup\pgfkeys@unpack#3=\pgfkeysnovalue=\pgfkeys@stop
    }{%
      \endgroup\RaccoonOriginalQuoteParser{#3}%
    }%
  }%
}
\let\RaccoonUseTikzLibrary\use@@tikzlibrary
\def\use@@tikzlibrary#1{%
  \edef\RaccoonTikzLibraries{#1}%
  \pgfutil@for\RaccoonTikzLibrary:=\RaccoonTikzLibraries\do{%
    \expandafter\pgfkeys@spdef\expandafter\RaccoonTikzLibrary\expandafter{\RaccoonTikzLibrary}%
    \def\RaccoonQuotesLibrary{quotes}%
    \ifx\RaccoonTikzLibrary\RaccoonQuotesLibrary
      \let\tikz@quote@parser\RaccoonOriginalQuoteParser
      \let\use@@tikzlibrary\RaccoonUseTikzLibrary
    \fi
  }%
  \RaccoonUseTikzLibrary{#1}%
}
\makeatother`
        : '';
    // The bundled SVG driver carries stroke="none" from text boxes into nested
    // pictures. Restore PGF's current stroke only for paths that actually draw.
    const chemistryPreamble = chemistry
        ? String.raw `\makeatletter
\newcount\RaccoonPictureDepth
\let\RaccoonBeginPicture\pgfsys@beginpicture
\let\RaccoonEndPicture\pgfsys@endpicture
\def\pgfsys@beginpicture{\advance\RaccoonPictureDepth by1\RaccoonBeginPicture}
\def\pgfsys@endpicture{\RaccoonEndPicture\advance\RaccoonPictureDepth by-1}
\def\RaccoonNestedStroke{%
  \ifnum\RaccoonPictureDepth>1
    \ifx\pgf@sys@svg@last@stroke\relax\else
      \pgf@sys@svg@gs{stroke="\pgf@sys@svg@last@stroke"}%
    \fi
  \fi
}
\let\RaccoonStroke\pgfsys@stroke
\let\RaccoonFillStroke\pgfsys@fillstroke
\def\pgfsys@stroke{\RaccoonNestedStroke\RaccoonStroke}
\def\pgfsys@fillstroke{\RaccoonNestedStroke\RaccoonFillStroke}
\makeatother`
        : '';
    let svg = await (0, node_tikzjax_1.default)(input, {
        texPackages: {
            amsmath: '',
            amssymb: '',
            ...(chemistry ? { chemfig: '' } : {}),
            ...(plots ? { pgfplots: '' } : {}),
        },
        // Bundled libraries cover axis arrows, interval braces and two-axis label offsets.
        addToPreamble: `\\usetikzlibrary{arrows.meta,decorations.pathreplacing,positioning${angles ? ',angles' : ''}${quotes ? ',quotes' : ''}}` +
            '\n' +
            plotPreamble +
            '\n' +
            cjkPreamble +
            '\n' +
            chemistryPreamble +
            '\n' +
            quotePreamble,
        disableOptimize: true,
    });
    svg = svg.replace(/(<g\b[^>]*data-raccoon-cjk="([0-9A-F]+)"[^>]*>)([\s\S]*?)<\/g>/g, (group, opening, hex, content) => {
        const character = cjk.get(hex);
        if (!character)
            return group;
        const weight = /data-series="[^"]*b/.test(opening) ? '700' : '400';
        const style = /data-shape="(?:it|sl)"/.test(opening) ? 'italic' : 'normal';
        return (opening +
            content.replace(/<text\b([^>]*)>[\s\S]*?<\/text>/g, (_text, attrs) => `<text${attrs.replace(/font-family="[^"]*"/, 'font-family="system-ui, sans-serif"')} font-weight="${weight}" font-style="${style}">${character}</text>`) +
            '</g>');
    });
    // SVGs displayed as images cannot use the page's fonts; embed only fonts actually used.
    const root = node_path_1.default.dirname(require.resolve('node-tikzjax/package.json'));
    const fonts = new Set([...svg.matchAll(/font-family="([a-zA-Z0-9]+)"/g)].map(match => match[1]));
    let css = '';
    for (const font of fonts) {
        const bytes = (0, node_fs_1.readFileSync)(node_path_1.default.join(root, 'css/bakoma/ttf', `${font}.ttf`));
        css += `@font-face{font-family:${font};src:url(data:font/ttf;base64,${bytes.toString('base64')})}`;
    }
    if (css)
        svg = svg.replace(/(<svg\b[^>]*>)/, `$1<defs><style>${css}</style></defs>`);
    if (Buffer.byteLength(svg) > texRenderer_1.TEX_SVG_LIMIT)
        throw new Error('TeX image too large');
    node_worker_threads_1.parentPort.postMessage(svg);
}
void render().catch(() => node_worker_threads_1.parentPort.postMessage(null));
//# sourceMappingURL=texWorker.js.map