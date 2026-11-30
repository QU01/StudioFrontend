// CV-4: registra el tipo de paso `sketch` (boceto del visor) para el árbol: su icono. Se edita
// en el visor (`useCadShell.beginEdit` lo desvía a `useSketchEditor`), no en `ParamPanel`.

import { registerStepKind } from "../shell/stepKinds";

registerStepKind("sketch", { icon: "sketch" });
