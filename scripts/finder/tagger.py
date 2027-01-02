"""The model: an Ettin encoder with two small layers on top. For every piece of a word, one score for each kind and one for each kind starting."""
import torch,torch.nn as nn
from transformers import AutoModel,PreTrainedTokenizerFast
from transformers.utils import logging as _l; _l.disable_progress_bar(); _l.set_verbosity_error()
C=['name','organisation','address','contact','id','account','dob','code','health']
tok=PreTrainedTokenizerFast(tokenizer_file='enc/32m/tokenizer.json')
class Tagger(nn.Module):
    def __init__(s,init):
        super().__init__(); s.enc=AutoModel.from_pretrained(init,attn_implementation='sdpa'); h=s.enc.config.hidden_size; s.drop=nn.Dropout(.1); s.head=nn.Sequential(nn.Linear(h,h),nn.GELU(),nn.Linear(h,2*len(C)))
    def forward(s,ids,mask): return s.head(s.drop(s.enc(input_ids=ids,attention_mask=mask).last_hidden_state))
