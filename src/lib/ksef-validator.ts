import fs from "fs";
import path from "path";
import { validateXML } from "xmllint-wasm";

let cachedSchemas: { fileName: string; contents: string }[] | null = null;

function loadSchemas() {
  if (cachedSchemas) return cachedSchemas;

  const schemasDir = path.join(process.cwd(), "src", "ksef", "schemas");
  let schemaFa3 = fs.readFileSync(path.join(schemasDir, "schemat_FA(3)_v1-0E.xsd"), "utf8");
  // Zamiana zdalnego adresu importu na plik lokalny w paczce schematów
  schemaFa3 = schemaFa3.replace(
    "http://crd.gov.pl/xml/schematy/dziedzinowe/mf/2022/01/05/eD/DefinicjeTypy/StrukturyDanych_v10-0E.xsd",
    "StrukturyDanych_v10-0E.xsd"
  );

  const schemaStruktury = fs.readFileSync(path.join(schemasDir, "StrukturyDanych_v10-0E.xsd"), "utf8");
  const schemaTypy = fs.readFileSync(path.join(schemasDir, "ElementarneTypyDanych_v10-0E.xsd"), "utf8");
  const schemaKody = fs.readFileSync(path.join(schemasDir, "KodyKrajow_v10-0E.xsd"), "utf8");

  cachedSchemas = [
    { fileName: "ElementarneTypyDanych_v10-0E.xsd", contents: schemaTypy },
    { fileName: "KodyKrajow_v10-0E.xsd", contents: schemaKody },
    { fileName: "StrukturyDanych_v10-0E.xsd", contents: schemaStruktury },
    { fileName: "schemat_FA(3)_v1-0E.xsd", contents: schemaFa3 },
  ];

  return cachedSchemas;
}

export type ValidationResult = {
  valid: boolean;
  errors: {
    message: string;
    lineNumber?: number;
  }[];
  rawOutput?: string;
};

export async function validateFa3Xml(xml: string): Promise<ValidationResult> {
  const schemas = loadSchemas();
  const res = await validateXML({
    xml: [{ fileName: "faktura.xml", contents: xml }],
    schema: schemas,
  });

  return {
    valid: res.valid,
    errors: (res.errors ?? []).map((err) => ({
      message: err.message,
      lineNumber: err.loc?.lineNumber,
    })),
    rawOutput: res.rawOutput,
  };
}

