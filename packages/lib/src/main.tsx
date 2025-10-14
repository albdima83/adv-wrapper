import { render } from "preact/compat";
import { AdsWrapperContainer } from "./component/AdsWrapperContainer";

render(<AdsWrapperContainer />, document.getElementById("adm-adv-root") as HTMLDivElement);
