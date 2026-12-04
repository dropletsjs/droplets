export default ({ data }) => `<p data-testid="bare">${data.ok?.status === "fulfilled" && data.ok.value === true ? "bare ok" : "?"}</p>`;
