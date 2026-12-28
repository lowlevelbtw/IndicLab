"""Exercise only the pinned local Voicebox pure text-chunking component."""
import hashlib
import importlib.util
import json
from pathlib import Path
import numpy

root = Path(__file__).resolve().parent.parent
source = root / 'voicebox/backend/utils/chunked_tts.py'
assert hashlib.sha256(source.read_bytes()).hexdigest() == 'b973eb148e6b0271fc464076415fa6c1803546c36049e160563f9204898b2d19'
spec = importlib.util.spec_from_file_location('voicebox_chunked_component', source)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
fixtures = json.loads((root/'indic/corpus/hi-Deva.candidate.json').read_text())['cases']
s = ''.join(chr(int(x,16)) for x in next(c for c in fixtures if c['id']=='GRA-001')['scalars'])
cases = [('GRA-001-hard-cut', s*100, 800), ('GRA-001-aligned-control', s*100, 792),
         ('GRA-001-danda-boundaries', (s*19+'।')*10, 800)]
results = []
for name,text,budget in cases:
    chunks = module.split_text_into_chunks(text,budget,measure=module.chunk_measure_for_engine('chatterbox'))
    results.append({'id':name,'input':text,'budget':budget,'chunks':chunks,
                    'byte_lengths':[len(c.encode()) for c in chunks], 'python_reassembled':''.join(chunks)==text})
payload = {'commit':'3448b18eb769349bf64a1e54737aa368a1446678',
           'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(), 'numpy':numpy.__version__,
           'scope':'actual pure local application chunking function only; no model/audio inference', 'cases':results}
(Path(__file__).parent/'voicebox-observed.json').write_text(json.dumps(payload,ensure_ascii=False,indent=2))
