"""
Makes the small private-detail model that comes with Halfdoor, from the published one: GLiNER PII Edge v1.0
by Knowledgator, Apache 2.0. It needs Python 3.11 or newer and onnx 1.24.0, numpy and, for --fit, onnxruntime 1.32.0 and tokenizers.

    python scripts/specialist-model.py            downloads the published model (181 MB), checks it, writes build/specialist/
    python scripts/specialist-model.py --fit      also works out scripts/specialist-trim.json again first

What is changed:
1. The last step compares every word with every label through one matrix of 2304 by 3072. Two thirds of that
   depends only on the word or only on the label, so it is worked out once for each, not once for each pair.
   The numbers stay the same.
2. Of the 3072 hidden units in that step, the 1536 that matter most are kept, and the weights after them are fitted
   again so the scores stay as close as they can to the published model's. Only the published model's own
   scores are used for this, never the answers. Files: fixtures/private, contracts and tasks. Checked on service/bench/sets/first.
3. Weights are stored as 16-bit numbers and widened when the model loads, which halves the file.
"""
import base64, hashlib, json, pathlib, re, sys, urllib.request
import numpy as np, onnx
from onnx import TensorProto as T, helper as H, numpy_helper as N

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT, TRIM = ROOT / 'build' / 'specialist', ROOT / 'scripts' / 'specialist-trim.json'
REVISION = 'ac1f99e7bb9fd595cc04bec15e608072971a3c0b'
FROM = f'https://huggingface.co/knowledgator/gliner-pii-edge-v1.0/resolve/{REVISION}/'
PUBLISHED = {'onnx/model.onnx': '4ca588722e6d79447ad4c9c230eeba3d9d472c672a9598184a34e9f77fc35836', 'tokenizer.json': '84b3a9b18f04a0ccd03b72d9f871b7e0bec40fd7021ef50bc30a7c3693c11205'}
KEEP, HIDDEN, SIZE = 1536, 3072, 768
LABELS = ['name', 'first name', 'organization', 'location address', 'location city', 'account number', 'passport number', 'dob', 'condition', 'drug', 'medical process', 'username']
S = '/core/scorer/'


def published(name):
    """A published file, downloaded once. One that is not exactly the file this was written for is refused."""
    at = OUT / 'published' / pathlib.Path(name).name
    if not at.exists():
        at.parent.mkdir(parents=True, exist_ok=True)
        urllib.request.urlretrieve(FROM + name, at)
    if hashlib.sha256(at.read_bytes()).hexdigest() != PUBLISHED[name]: sys.exit(f'{at} is not the published file. Delete it and try again.')
    return at


def find(g, op, end): return next(n for n in g.node if n.op_type == op and n.name.endswith(end))


def reorder(m):
    """Change 1."""
    g = m.graph
    init = {i.name: i for i in g.initializer}
    first = find(g, 'MatMul', S + 'out_mlp/out_mlp.0/MatMul')
    W = N.to_array(init[first.input[1]])
    assert W.shape == (3 * SIZE, HIDDEN), W.shape
    word, label = S + 'Reshape_output_0', S + 'Reshape_1_output_0'  # [1, words, 1, 2, 768] and [1, 1, labels, 2, 768]
    new = []
    def const(name, a): g.initializer.append(N.from_array(a, name)); return name
    def node(op, ins, name, **k): new.append(H.make_node(op, ins, [name], name='/halfdoor/' + name, **k)); return name
    for i, part in enumerate(('word', 'label', 'pair')): const('hd_w_' + part, W[SIZE * i:SIZE * (i + 1)].copy())
    zero, one = const('hd_0', np.array(0, np.int64)), const('hd_1', np.array(1, np.int64))
    half = lambda x, i, name: node('Gather', [x, i], name, axis=3)
    a = node('MatMul', [half(word, zero, 'hd_t0'), 'hd_w_word'], 'hd_word')
    b = node('MatMul', [half(label, zero, 'hd_l0'), 'hd_w_label'], 'hd_label')
    both = node('Mul', [half(word, one, 'hd_t1'), half(label, one, 'hd_l1')], 'hd_both')
    pair = node('MatMul', [both, 'hd_w_pair'], 'hd_pair')
    new.append(H.make_node('Add', [node('Add', [a, b], 'hd_wl'), pair], [first.output[0]], name='/halfdoor/sum'))
    at = list(g.node).index(first)
    keep = [*list(g.node)[:at], *new, *list(g.node)[at + 1:]]
    while True:  # drop the steps whose results are no longer used
        used = {i for n in keep for i in n.input} | {o.name for o in g.output}
        for n in keep:
            for x in n.attribute:
                if x.type == onnx.AttributeProto.GRAPH: used |= {i for k in x.g.node for i in k.input}
        left = [n for n in keep if any(o in used for o in n.output)]
        if len(left) == len(keep): break
        keep = left
    del g.node[:]; g.node.extend(keep)
    left = [i for i in g.initializer if i.name in used]
    del g.initializer[:]; g.initializer.extend(left)
    del g.value_info[:]


def weights(m):
    last = find(m.graph, 'MatMul', 'out_mlp.3/MatMul')
    return {'V': last.input[1], 'b': 'core.scorer.out_mlp.3.bias', 'bias': 'core.scorer.out_mlp.0.bias'}, last.input[0]


def value(m, name): return N.to_array(next(i for i in m.graph.initializer if i.name == name))


def put(m, name, a):
    i = next(k for k, t in enumerate(m.graph.initializer) if t.name == name)
    m.graph.initializer[i].CopyFrom(N.from_array(a.astype(np.float32), name))


def fit(m, words):
    """Works out change 2 and writes it down."""
    import onnxruntime as ort
    from tokenizers import Tokenizer
    names, hidden = weights(m)
    V, b = value(m, names['V']), value(m, names['b'])
    look = onnx.ModelProto(); look.CopyFrom(m)
    look.graph.output.append(H.make_tensor_value_info(hidden, T.FLOAT, None))
    s, tk, rng = ort.InferenceSession(look.SerializeToString()), Tokenizer.from_file(str(words)), np.random.default_rng(0)
    encode = lambda w: tk.encode(w, add_special_tokens=False).ids
    def rows(folder, share):
        """The hidden units and scores for likely details, and for a small share of all the rest."""
        H_, Y = [], []
        for f in sorted(p for p in (ROOT / folder).rglob('*') if p.suffix in ('.txt', '.md', '.csv', '.eml') and p.is_file()):
            t = f.read_text('utf8')
            for at in range(0, len(t), 2400):
                w = re.findall(r'\w+(?:[-_]\w+)*|\S', t[at:at + 2400])
                if not w: continue
                ids = [50281] + [i for l in LABELS for i in [50368] + [j for p in l.split() for j in encode(p)]] + [50369]; mask = [0] * len(ids)
                for n, x in enumerate(w):
                    for c, i in enumerate(encode(x)): ids.append(i); mask.append(0 if c else n + 1)
                one = lambda a: np.array([a], np.int64)
                y, h = s.run(None, {'input_ids': one(ids + [50282]), 'attention_mask': one([1] * (len(ids) + 1)), 'words_mask': one(mask + [0]), 'text_lengths': one([len(w)])})
                y, h = y.reshape(-1, 3), h.reshape(-1, HIDDEN)
                keep = (y.max(1) > -3.5) | (rng.random(len(y)) < share)
                H_.append(h[keep]); Y.append(y[keep])
        return np.concatenate(H_), np.concatenate(Y)
    sets = [rows(f'fixtures/{f}', .06) for f in ('private', 'contracts', 'tasks')]
    X, Y = np.concatenate([a for a, _ in sets]), np.concatenate([y for _, y in sets])
    w = (1 + 4 * (Y.max(1) > -3))[:, None]
    k = np.sort(np.argsort(-((X * w).std(0) * np.linalg.norm(V, axis=1)))[:KEEP])
    drop = np.setdiff1d(np.arange(HIDDEN), k)
    A = np.c_[X[:, k], np.ones(len(X))]
    G = (A * w).T @ A
    ridge = np.r_[np.full(KEEP, 20.0 * KEEP / 512 * np.median(np.diag(G)) / 1000 + 1), 1e-3]
    D = np.linalg.solve(G + np.diag(ridge), (A * w).T @ (X[:, drop] @ V[drop]))
    V2, b2 = (V[k] + D[:-1]).astype(np.float32), (b + D[-1]).astype(np.float32)
    Xc, Yc = rows('service/bench/sets/first/files', .1)
    sure = lambda x: 1 / (1 + np.exp(-x))
    e = np.abs(sure(Xc[:, k] @ V2 + b2) - sure(Yc))[Yc > -2.5]
    print(f'Fitted on {len(X)} pairs. On files it was not fitted on, likely scores moved by {e.mean():.3f} on average and {e.max():.3f} at most, out of 1.')
    text = lambda a: base64.b64encode(a.tobytes()).decode()
    TRIM.write_text(json.dumps({'about': 'Made by specialist-model.py --fit. Little-endian: 16-bit whole numbers, then 32-bit floats.', 'keep': text(k.astype('<u2')), 'weights': text(V2.astype('<f4')), 'bias': text(b2.astype('<f4'))}, indent=1) + '\n')


def trim(m):
    """Change 2."""
    z = json.loads(TRIM.read_text())
    read = lambda name, kind: np.frombuffer(base64.b64decode(z[name]), kind)
    k = read('keep', '<u2').astype(int); names, _ = weights(m)
    for part in ('word', 'label', 'pair'): put(m, 'hd_w_' + part, value(m, 'hd_w_' + part)[:, k])
    put(m, names['bias'], value(m, names['bias'])[k])
    put(m, names['V'], read('weights', '<f4').reshape(KEEP, 3)); put(m, names['b'], read('bias', '<f4'))


def halve(m):
    """Change 3."""
    casts, all_ = [], list(m.graph.initializer)
    del m.graph.initializer[:]
    for i in all_:
        a = N.to_array(i)
        if a.dtype == np.float32 and a.size > 1000:
            assert np.abs(a).max() < 65000
            m.graph.initializer.append(N.from_array(a.astype(np.float16), i.name + '_16'))
            casts.append(H.make_node('Cast', [i.name + '_16'], [i.name], name='/halfdoor/widen/' + i.name, to=T.FLOAT))
        else: m.graph.initializer.append(i)
    nodes = list(m.graph.node)
    del m.graph.node[:]; m.graph.node.extend(casts + nodes)


if __name__ == '__main__':
    words, m = published('tokenizer.json'), onnx.load(published('onnx/model.onnx'))
    reorder(m)
    if '--fit' in sys.argv: fit(m, words)
    trim(m); halve(m)
    m.metadata_props.add(key='changed_by', value='Halfdoor: last step reordered and trimmed to 1536 units, weights stored as 16-bit. From ' + FROM)
    onnx.checker.check_model(m)
    (OUT / 'details.onnx').write_bytes(m.SerializeToString(deterministic=True))
    (OUT / 'tokenizer.json').write_bytes(words.read_bytes())
    for f in ('details.onnx', 'tokenizer.json'): print(f, (OUT / f).stat().st_size, hashlib.sha256((OUT / f).read_bytes()).hexdigest())
