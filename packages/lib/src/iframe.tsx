import { render } from "preact/compat";
import { AdsIframeContainer } from "./component/AdsIframeContainer";

render(<AdsIframeContainer />, document.getElementById("adm-adv-root") as HTMLDivElement);
