import { toPosix } from "../../kit/paths.js";
import { collectImportBindings } from "./import-bindings.js";

export const noNonEntityRepositoryReturn = {
  id: "no-non-entity-repository-return",
  meta: {
    type: "problem",
    docs: {
      description:
        "Require repository methods to hand back domain entities and boolean methods to be phrased as questions.",
    },
    schema: [],
  },
  create(context) {
    if (!repositorySuffixes.some(endsPathWith(context.filename))) return {};
    let bindings = new Map();

    function inspectSignature(member, returnType, genericNames) {
      if (!returnType) return;
      const name = readMemberName(member);
      if (
        !returnsDomainShape(returnType, { genericNames, bindings }) &&
        !(yieldsNumber(returnType) && namesABulkWrite(name))
      ) {
        context.report({
          node: member,
          message: `Repository method ${name} hands back a type that is no domain entity. Return an entity or aggregate brought in from a *.entity or *.aggregate module, optionally inside a Promise, Array or ReadonlyArray wrapper, or in a union with null or undefined; void and boolean are accepted as well, and a number from a bulk write whose name opens with a write verb, such as deleteExpired or markAllRead, which says how many rows it changed. Ids, DTOs, projections and raw rows let storage details escape the aggregate: give back the entity, rebuild it with the mapper, or move this query into the adapter of a port made for it. A module table that is no aggregate, such as a registry or an outbox, has no repository: a service that injects \`<MODULE>_DB\` reads and writes it, one query per call and no transaction.`,
        });
        return;
      }
      if (!yieldsBoolean(returnType) || readsAsQuestion(name)) return;
      context.report({
        node: member,
        message: `Repository method ${name} answers with a boolean, so its name should read like a yes-or-no question, so is, has or exists must come first. Rename it, for example isPaused, hasComments or existsForTask; names opening with delete or insert, such as deleteById or insert, which say whether they wrote, are exempt.`,
      });
    }

    return {
      Program(program) {
        bindings = collectImportBindings(program);
      },
      TSInterfaceDeclaration(node) {
        const genericNames = listTypeParameterNames(node);
        for (const signature of node.body.body) {
          if (signature.type !== "TSMethodSignature") continue;
          inspectSignature(
            signature,
            signature.returnType?.typeAnnotation,
            genericNames,
          );
        }
      },
      MethodDefinition(node) {
        if (node.kind === "constructor" || isHiddenMember(node)) return;
        inspectSignature(
          node,
          node.value.returnType?.typeAnnotation,
          listTypeParameterNames(findOwningClassDeclaration(node)),
        );
      },
    };
  },
};

const repositorySuffixes = ["repository.ts", "repository.port.ts"];

function endsPathWith(filename) {
  const path = toPosix(filename);
  return (suffix) => path.endsWith(suffix);
}

function findOwningClassDeclaration(node) {
  let current = node.parent;
  while (current && current.type !== "ClassDeclaration") {
    current = current.parent;
  }
  return current;
}

function isHiddenMember(node) {
  return node.accessibility === "private" || node.accessibility === "protected";
}

function listTypeParameterNames(owner) {
  const params = owner?.typeParameters?.params ?? [];
  return new Set(params.map((param) => param.name.name));
}

function readMemberName(member) {
  if (member.computed || member.key.type !== "Identifier") return "<computed>";
  return member.key.name;
}

function returnsDomainShape(type, scope) {
  switch (type.type) {
    case "TSVoidKeyword":
    case "TSNeverKeyword":
    case "TSBooleanKeyword":
    case "TSNullKeyword":
    case "TSUndefinedKeyword":
      return true;
    case "TSArrayType":
      return returnsDomainShape(type.elementType, scope);
    case "TSParenthesizedType":
      return returnsDomainShape(type.typeAnnotation, scope);
    case "TSUnionType":
      return type.types.every((member) => returnsDomainShape(member, scope));
    case "TSTypeReference":
      return referencesDomainShape(type, scope);
    default:
      return false;
  }
}

function referencesDomainShape(reference, scope) {
  if (reference.typeName.type !== "Identifier") return false;
  const name = reference.typeName.name;
  if (isEntityWrapper(name)) {
    const inner = reference.typeArguments?.params[0];
    return inner === undefined || returnsDomainShape(inner, scope);
  }
  if (scope.genericNames.has(name)) return true;
  return isImportedFromDomainModule(scope.bindings.get(name));
}

function isEntityWrapper(name) {
  return ["Promise", "Array", "ReadonlyArray"].includes(name);
}

function isImportedFromDomainModule(binding) {
  if (!binding || binding.form === "namespace") return false;
  return [".aggregate", ".entity"].some((ending) =>
    binding.source.endsWith(ending),
  );
}

function yieldsBoolean(type) {
  return unwrapPromise(type).type === "TSBooleanKeyword";
}

function yieldsNumber(type) {
  return unwrapPromise(type).type === "TSNumberKeyword";
}

function unwrapPromise(type) {
  let current = type;
  for (;;) {
    if (current.type === "TSParenthesizedType") {
      current = current.typeAnnotation;
    } else if (isFilledPromise(current)) {
      current = current.typeArguments.params[0];
    } else {
      return current;
    }
  }
}

function isFilledPromise(type) {
  return (
    type.type === "TSTypeReference" &&
    type.typeName.type === "Identifier" &&
    type.typeName.name === "Promise" &&
    (type.typeArguments?.params.length ?? 0) > 0
  );
}

const BULK_WRITE_VERBS = [
  "delete",
  "insert",
  "update",
  "upsert",
  "remove",
  "purge",
  "prune",
  "mark",
  "clear",
  "reset",
  "expire",
  "revoke",
  "archive",
];

function namesABulkWrite(name) {
  return BULK_WRITE_VERBS.some((verb) => startsWithWord(name, verb));
}

function readsAsQuestion(name) {
  return ["is", "has", "exists", "delete", "insert"].some((prefix) =>
    startsWithWord(name, prefix),
  );
}

function startsWithWord(name, prefix) {
  if (!name.startsWith(prefix)) return false;
  const next = name[prefix.length];
  if (next === undefined) return true;
  return (next >= "A" && next <= "Z") || (next >= "0" && next <= "9");
}
