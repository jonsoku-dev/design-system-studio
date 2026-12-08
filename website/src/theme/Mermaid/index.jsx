import { useColorMode } from '@docusaurus/theme-common';
import Mermaid from '@theme-original/Mermaid';

// In dark mode Docusaurus draws each diagram twice with one ID, and some stay empty.
// A key for each color mode gives every drawing its own ID.
export default function MermaidByColorMode(props) {
  const { colorMode } = useColorMode();
  return <Mermaid key={colorMode} {...props} />;
}
