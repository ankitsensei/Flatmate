/**
 * Manual mock for `react-native-svg` (placed in the root `__mocks__`
 * directory, which Jest applies automatically to node_modules packages).
 *
 * The library draws through native views that do not exist under Node, and
 * v15 ships no bundled mock, so every exported element becomes a plain View.
 * That is all lucide-react-native's icons need in order to render.
 */
const React = require('react');
const { View } = require('react-native');

const cache = {};

function make(name) {
  if (!cache[name]) {
    const Mock = React.forwardRef(function MockSvg(props, ref) {
      const { children, ...rest } = props;
      return React.createElement(View, { ...rest, ref }, children);
    });
    Mock.displayName = name;
    cache[name] = Mock;
  }
  return cache[name];
}

const moduleExports = { __esModule: true, default: make('Svg') };

module.exports = new Proxy(moduleExports, {
  get(target, prop) {
    if (prop in target) return target[prop];
    if (typeof prop !== 'string') return undefined;
    return make(prop);
  },
  has: () => true,
});
