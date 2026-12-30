import { moduleSourceVisitors } from "../../kit/module-sources.js";
import {
  codeLanguage,
  libraryExceptions,
} from "./outside-library-exceptions.js";
import {
  isInAdapter,
  locateShippedFile,
  outsidePackage,
} from "./ports-and-libraries.js";

export const outsideLibrariesStayInAdapters = {
  id: "outside-libraries-stay-in-adapters",
  meta: {
    type: "problem",
    docs: {
      description:
        "Let a file of the core, the host or the server import an outside library, a type or an `import()` included, only from a module's `adapters/` or `database/` folder, the libraries the code is written with and the exceptions an ADR allows apart.",
    },
    schema: [],
    messages: {
      outside:
        "`{{library}}` is an outside library, and only an adapter knows it, so that it can be replaced without touching the rest: a file of a module's `adapters/` or `database/` folder, never a port. Ask a port for what you need and call the library from its adapter. A place that must know the library is an exception of `outside-library-exceptions.js`, which names the ADR that allows it (ADR-0337).",
    },
  },
  create(context) {
    const place = locateShippedFile(context.filename);
    if (place === null || isInAdapter(place)) return {};
    return moduleSourceVisitors((node, source) => {
      const library = outsidePackage(source);
      if (library === null || isAllowed(place.path, library)) return;
      context.report({ node, messageId: "outside", data: { library } });
    });
  },
};

function isAllowed(path, library) {
  return (
    codeLanguage.test(library) ||
    libraryExceptions.some(
      (exception) =>
        exception.library.test(library) && exception.files.test(path),
    )
  );
}
