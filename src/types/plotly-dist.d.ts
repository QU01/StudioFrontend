// `react-plotly.js` ya empaqueta `plotly.js/dist/plotly`; el runtime de widgets lo importa
// perezosamente (api.loadPlotly) y comparte el mismo chunk. Sólo faltaba el tipo.
declare module "plotly.js/dist/plotly" {
  export * from "plotly.js";
}
