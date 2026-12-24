// OUMUA abstract syntax tree.
import type { Span } from "./diagnostics.js";
import type { Type } from "./types.js";

// ---------- Type syntax ----------
export type TypeNode =
  | { kind: "named"; name: string; args: TypeNode[]; span: Span }
  | { kind: "optional"; inner: TypeNode; span: Span }
  | { kind: "func"; params: TypeNode[]; ret: TypeNode; span: Span };

// ---------- Declarations ----------
export interface TypeParamNode { name: string; bound?: TypeNode; span: Span }
export interface Param { name: string; type?: TypeNode; span: Span }

export interface FunctionDecl {
  kind: "function";
  name: string;
  typeParams: TypeParamNode[];
  params: Param[];
  ret?: TypeNode;
  body?: Block; // absent for native / interface signatures
  isAsync: boolean;
  isNative: boolean;
  exported: boolean;
  isTool?: boolean;
  doc?: string;
  span: Span;
  // filled by checker
  sym?: unknown;
}

/** `ai task name(params) -> T { field: value ... }` and `ai agent ...` */
export interface AiField { name: string; value: Expr; span: Span }
export interface AiDecl {
  kind: "ai";
  aiKind: "task" | "agent";
  name: string;
  params: Param[];
  ret: TypeNode;
  fields: AiField[];
  exported: boolean;
  span: Span;
  sym?: unknown;
  config?: unknown; // validated static configuration (checker)
}

export interface FieldDecl { name: string; mutable: boolean; type: TypeNode; init?: Expr; span: Span }

export interface ClassDecl {
  kind: "class";
  name: string;
  typeParams: TypeParamNode[];
  implements: TypeNode[];
  fields: FieldDecl[];
  init?: FunctionDecl;
  methods: FunctionDecl[];
  exported: boolean;
  span: Span;
}

export interface InterfaceDecl {
  kind: "interface";
  name: string;
  typeParams: TypeParamNode[];
  methods: FunctionDecl[];
  exported: boolean;
  span: Span;
}

export interface ExtendDecl {
  kind: "extend";
  target: TypeNode; // e.g. List<T>
  methods: FunctionDecl[];
  span: Span;
}

export interface NamespaceDecl {
  kind: "namespace";
  name: string;
  functions: FunctionDecl[];
  bindings: LetStmt[];
  span: Span;
}

export interface ImportDecl {
  kind: "import";
  names: { name: string; alias: string; span: Span }[];
  path: string;
  span: Span;
}

export interface TestDecl { kind: "test"; name: string; body: Block; span: Span }

export type Item = FunctionDecl | ClassDecl | InterfaceDecl | ExtendDecl | NamespaceDecl | ImportDecl | TestDecl | AiDecl | Stmt;

export interface Program { file: string; items: Item[] }

// ---------- Statements ----------
export interface LetStmt { kind: "let"; name: string; mutable: boolean; type?: TypeNode; init: Expr; exported: boolean; span: Span; sym?: unknown }
export interface ExprStmt { kind: "expr"; expr: Expr; span: Span }
export interface ReturnStmt { kind: "return"; value?: Expr; span: Span }
export interface IfStmt { kind: "if"; cond: Expr; then: Block; else?: Block | IfStmt; span: Span }
export interface WhileStmt { kind: "while"; cond: Expr; body: Block; span: Span }
export interface ForStmt { kind: "for"; name: string; iterable: Expr; body: Block; span: Span; sym?: unknown; iterKind?: string; hidden?: unknown[] }
export interface BreakStmt { kind: "break"; span: Span }
export interface ContinueStmt { kind: "continue"; span: Span }
export interface AssignStmt { kind: "assign"; target: Expr; op: string; value: Expr; span: Span; opType?: Type }
export interface Block { kind: "block"; stmts: Stmt[]; span: Span }

export type Stmt = LetStmt | ExprStmt | ReturnStmt | IfStmt | WhileStmt | ForStmt | BreakStmt | ContinueStmt | AssignStmt | Block;

// ---------- Expressions ----------
interface ExprBase { span: Span; ty?: Type }

export interface IntLit extends ExprBase { kind: "int"; value: bigint }
export interface FloatLit extends ExprBase { kind: "float"; value: number }
export interface StrLit extends ExprBase { kind: "string"; value: string }
export interface BoolLit extends ExprBase { kind: "bool"; value: boolean }
export interface TemplateLit extends ExprBase { kind: "template"; parts: (string | Expr)[] }
export interface ListLit extends ExprBase { kind: "list"; items: Expr[] }
export interface MapLit extends ExprBase { kind: "map"; entries: { key: Expr; value: Expr }[] }
export interface SetLit extends ExprBase { kind: "set"; items: Expr[] }
export interface Ident extends ExprBase { kind: "ident"; name: string; typeArgs?: TypeNode[]; ref?: unknown }
export interface SelfExpr extends ExprBase { kind: "self"; ref?: unknown }
export interface Binary extends ExprBase { kind: "binary"; op: string; left: Expr; right: Expr; operandType?: Type }
export interface Unary extends ExprBase { kind: "unary"; op: string; operand: Expr }
export interface Call extends ExprBase { kind: "call"; callee: Expr; args: Expr[]; target?: unknown; reflect?: unknown }
export interface Member extends ExprBase { kind: "member"; object: Expr; name: string; typeArgs?: TypeNode[]; target?: unknown }
export interface Index extends ExprBase { kind: "index"; object: Expr; index: Expr; target?: unknown }
export interface Lambda extends ExprBase { kind: "lambda"; params: Param[]; ret?: TypeNode; body: Block | Expr; info?: unknown }
export interface MatchArm { pattern: Pattern; body: Expr | Block; span: Span; bodyAlwaysReturns?: boolean }
export interface MatchExpr extends ExprBase { kind: "match"; subject: Expr; arms: MatchArm[]; asStatement?: boolean; hidden?: unknown }
export interface RangeExpr extends ExprBase { kind: "range"; lo: Expr; hi: Expr; inclusive: boolean }
export interface AwaitExpr extends ExprBase { kind: "await"; operand: Expr }
export interface TryExpr extends ExprBase { kind: "try"; operand: Expr; isResult?: boolean }

export type Expr =
  | IntLit | FloatLit | StrLit | BoolLit | TemplateLit | ListLit | MapLit | SetLit | Ident | SelfExpr
  | Binary | Unary | Call | Member | Index | Lambda | MatchExpr | RangeExpr | AwaitExpr | TryExpr;

// ---------- Patterns ----------
export type Pattern =
  | { kind: "wildcard"; span: Span }
  | { kind: "bind"; name: string; span: Span; sym?: unknown }
  | { kind: "literal"; value: Expr; span: Span }
  | { kind: "variant"; tag: "Some" | "Ok" | "Err"; inner: Pattern; span: Span }
  | { kind: "none"; span: Span };
