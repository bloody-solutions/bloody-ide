import { draw } from './blood-ui/bridge.js';

// One story per welcome screen. Media callbacks only report completed lines
// or interruptions. Blood chooses both performances and tracks the curse.
export function encounters(render = draw) {
  let state;
  return (event) => {
    const { visits, bats, provoked, rage, variants = [] } = state || {};
    state = JSON.parse(render('haunting', event, visits, bats, provoked, rage, variants));
    return state;
  };
}
